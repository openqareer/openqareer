import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { CANDIDATE_STATUS_OPTIONS } from '../../shared/candidateStatus';
import { mockSignedInCabinet } from '../fixtures/mockSignedInCabinet';
import { expectGates } from './gates';
import { expectLastActionReachable } from './lastActionReachable';

const SHOTS = process.env.B640_SHOTS;
const API = '**/api/v1/candidate';

const STATUSES = [
  ['looking', 'Присматриваюсь'],
  ['job_search', 'Ищу работу'],
  ['choosing_role', 'Ищу, кем работать'],
  ['changing_profession', 'Меняю профессию'],
  ['working', 'Работаю'],
] as const;

function statusState(current = 'job_search') {
  const label = STATUSES.find(([id]) => id === current)?.[1] ?? '';
  return {
    current: {
      status: current,
      label,
      title: label,
      targetProfession: null,
      since: null,
      chosen: true,
    },
    statuses: CANDIDATE_STATUS_OPTIONS.map(({ id, label: name, caption }) => ({
      id,
      label: name,
      caption,
    })),
    history: [
      { id: 'h2', status: 'job_search', title: 'Ищу работу', since: '2026-11-30T09:00:00.000Z' },
      {
        id: 'h1',
        status: 'choosing_role',
        title: 'Ищу, кем работать',
        since: '2026-11-26T09:00:00.000Z',
      },
    ],
    revert: null,
  };
}

function preview(body: { status: string; targetProfession?: string }) {
  const label = STATUSES.find(([id]) => id === body.status)?.[1] ?? '';
  const unchanged = body.status === 'job_search';
  return {
    from: 'job_search',
    to: body.status,
    title: body.targetProfession ? `${label}: ${body.targetProfession}` : label,
    unchanged,
    appears: unchanged
      ? []
      : ['План на первые 90 дней', 'Ближайшая встреча', 'Запись результата в профиль'],
    leaves: unchanged ? [] : ['Подборка новых вакансий по ролям', 'Следующий шаг по откликам'],
    stays: unchanged
      ? []
      : ['Ваши отклики и сохранённые вакансии', 'Профиль, проверки навыков и история изменений'],
    options:
      body.status === 'working'
        ? [
            { key: 'pauseAutoApply', label: 'Поставить автоотклики на паузу', checked: true },
            // B779: как на сервере — подборка раз в неделю, отметка по тому, включена ли она.
            {
              key: 'weeklySelection',
              label: 'Подборку в своей роли — раз в неделю',
              checked: false,
            },
          ]
        : [],
  };
}

interface Mocks {
  /** Сколько первых сохранений статуса отдать ошибкой. */
  readonly statusSaveFailures?: number;
  /** Сколько первых сохранений профиля отдать ошибкой. */
  readonly resumeSaveFailures?: number;
  /** Профиль не загрузился с первого раза. */
  readonly resumeFailures?: number;
  /** Чтение резюме падает, пока тест не вернёт `calls.resume.down = false`. */
  readonly resumeDown?: boolean;
  /** Правая колонка s01: условия, связи и резюме под вакансии. */
  readonly aside?: boolean;
}

const VERSIONS = [
  ['v-1', 'Head of Engineering', 'draft', '2026-11-10T09:00:00.000Z'],
  ['v-2', 'Engineering Manager', 'sent', '2026-11-08T09:00:00.000Z'],
  ['v-3', 'Руководитель платформы', 'sent', '2026-11-04T09:00:00.000Z'],
].map(([id, title, status, updatedAt]) => ({
  id,
  title,
  status,
  updatedAt,
  createdAt: updatedAt,
  requirements: [],
  revision: 1,
  sourceMasterRevision: 'm-1',
}));

async function mockAside(page: Page, full: boolean): Promise<void> {
  await page.route(`${API}/campaign`, (route) =>
    route.fulfill({
      json: {
        data: {
          roles: { value: full ? ['Руководитель разработки'] : [], origin: 'explicit' },
          regions: { value: [], origin: 'default' },
        },
      },
    }),
  );
  if (!full) return;
  await page.route(`${API}/decision-profile`, (route) =>
    route.fulfill({
      json: {
        data: {
          salaryFloor: 500_000,
          searchLocations: ['Москва'],
          workFormats: ['remote_home', 'home_market'],
        },
      },
    }),
  );
  await page.route(`${API}/connection-contacts?*`, (route) =>
    route.fulfill({
      json: {
        data: {
          items: [],
          total: 512,
          offset: 0,
          limit: 100,
          nextOffset: null,
          linkedinImport: { state: 'unknown', importedAt: null, importedCount: null },
        },
      },
    }),
  );
  await page.route(`${API}/resume/versions?*`, (route) =>
    route.fulfill({
      json: {
        data: { items: VERSIONS, nextCursor: null, totalCount: 14, currentMasterRevision: 'm-1' },
      },
    }),
  );
}

interface Calls {
  readonly statusPuts: unknown[];
  readonly resumePuts: Array<{ experience: Array<Record<string, unknown>> }>;
  readonly confirmed: string[];
  /** Пока `down`, каждое чтение резюме отдаёт сбой: другие читатели не «съедают» его вместо экрана. */
  readonly resume: { down: boolean };
}

async function openCabinet(page: Page, path: string, mocks: Mocks = {}): Promise<Calls> {
  const calls: Calls = {
    statusPuts: [],
    resumePuts: [],
    confirmed: [],
    resume: { down: mocks.resumeDown ?? false },
  };
  let saveFailures = mocks.statusSaveFailures ?? 0;
  let resumeFailures = mocks.resumeFailures ?? 0;
  await mockSignedInCabinet(page, { cabinetB640: true });
  await page.route(`${API}/status`, (route) => {
    if (route.request().method() !== 'PUT') return route.fulfill({ json: { data: statusState() } });
    if (saveFailures > 0) {
      saveFailures -= 1;
      return route.fulfill({
        status: 500,
        json: { error: { code: 'internal', message: 'Сбой.' } },
      });
    }
    const body = route.request().postDataJSON() as { status: string };
    calls.statusPuts.push(body);
    return route.fulfill({
      json: { data: { ...statusState(body.status), applied: { pauseAutoApply: false } } },
    });
  });
  await page.route(`${API}/status/preview`, (route) =>
    route.fulfill({ json: { data: { preview: preview(route.request().postDataJSON()) } } }),
  );
  let resumeSaveFailures = mocks.resumeSaveFailures ?? 0;
  await page.route(`${API}/resume`, (route) => {
    if (route.request().method() === 'PUT' && resumeSaveFailures > 0) {
      resumeSaveFailures -= 1;
      return route.fulfill({ status: 500, json: { error: { code: 'internal_error' } } });
    }
    if (route.request().method() === 'PUT') {
      const draft = route.request().postDataJSON();
      calls.resumePuts.push(draft);
      return route.fulfill({
        json: {
          data: {
            draft,
            savedAt: null,
            projection: {},
            evidenceFreshness: { valid: true, stale: [] },
          },
        },
      });
    }
    if (calls.resume.down || resumeFailures > 0) {
      if (!calls.resume.down) resumeFailures -= 1;
      return route.fulfill({
        status: 500,
        json: { error: { code: 'internal', message: 'Сбой.' } },
      });
    }
    return route.fallback();
  });
  await mockAside(page, mocks.aside ?? false);
  await page.route(`${API}/profile/experience/*/confirm`, (route) => {
    calls.confirmed.push(new URL(route.request().url()).pathname.split('/').at(-2) ?? '');
    return route.fulfill({ json: { data: { confirmed: true } } });
  });
  await page.goto(path, { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('cabinet-b640')).toBeVisible({ timeout: 15_000 });
  return calls;
}

const node = (page: Page, code: string) => page.locator(`[data-b640-node="${code}"]`);
const isNarrow = (page: Page) => (page.viewportSize()?.width ?? 0) < 768;
/** p07: на 1440 под формой есть и другие формы профиля, поэтому по названию. */
const savePlace = (page: Page) =>
  page.getByRole('button', { name: 'Сохранить место работы' }).filter({ visible: true });
/** s02: на широком окне это панель справа, на 390 — сам экран. */
const statusRoot = (page: Page) => page.getByRole('dialog', { name: 'Статус поиска' });

test.describe('B651: «Статус» (s02)', () => {
  test('выбор статуса, «Что изменится» и смена ведёт на «Сегодня»; гейты', async ({ page }) => {
    const calls = await openCabinet(page, '/app/profile/status');
    const screen = statusRoot(page);
    await expect(screen.getByRole('radio')).toHaveCount(5);
    await expect(screen.locator('label', { hasText: 'Ищу работу' }).first()).toContainText(
      'Текущий',
    );
    await expect(screen.getByRole('radio', { name: /Ищу работу/u })).toBeChecked();
    await expect(screen.getByRole('button', { name: 'Сменить статус' })).toHaveCount(0);

    await screen.getByRole('radio', { name: /^Работаю(?!,)/u }).check();
    await expect(screen.getByRole('heading', { name: 'Появится на «Сегодня»' })).toBeVisible();
    await expect(
      screen.getByRole('checkbox', { name: 'Поставить автоотклики на паузу' }),
    ).toBeChecked();
    await expectGates(page);

    await screen.getByRole('checkbox', { name: 'Поставить автоотклики на паузу' }).uncheck();
    await screen.getByRole('checkbox', { name: 'Подборку в своей роли — раз в неделю' }).check();
    await page.getByRole('button', { name: /^Сменить статус/u }).click();
    await expect(page).toHaveURL(/\/app\/today$/u);
    expect(calls.statusPuts).toEqual([
      { status: 'working', options: { pauseAutoApply: false, weeklySelection: true } },
    ]);
  });

  test('предложение из адреса: статус и профессия подставлены, чужое значение отброшено', async ({
    page,
  }) => {
    await openCabinet(
      page,
      `/app/profile/status?status=changing_profession&profession=${encodeURIComponent('Управление продуктом')}`,
    );
    const screen = statusRoot(page);
    await expect(screen.getByRole('radio', { name: 'Меняю профессию' })).toBeChecked();
    await expect(screen.getByLabel('Новая профессия')).toHaveValue('Управление продуктом');

    await page.goto('/app/profile/status?status=admin&profession=x', {
      waitUntil: 'domcontentloaded',
    });
    await expect(statusRoot(page).getByRole('radio', { name: /Ищу работу/u })).toBeChecked();
  });

  test('1440: панель 560 справа над «Профилем», кнопка внизу (макет g08s)', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-1440', 'только 1440');
    await openCabinet(page, '/app/profile/status');
    const sheet = statusRoot(page);
    await sheet.getByRole('radio', { name: /^Работаю(?!,)/u }).check();
    const box = (await sheet.boundingBox())!;
    expect([box.x, box.y, box.width].map(Math.round)).toEqual([856, 24, 560]);
    await expect(node(page, 's02').locator('.o13-me')).toBeVisible();
    await expect(sheet.getByRole('link', { name: /До выхода: план/u })).toHaveAttribute(
      'href',
      /before-start$/u,
    );
    await expectGates(page);
    await sheet.getByRole('button', { name: 'Закрыть' }).click();
    await expect(page).toHaveURL(/\/app\/profile$/u);
  });

  test('390: нижний лист над «Профилем», крестик закрывает; план до выхода', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile-390', 'только 390');
    await openCabinet(page, '/app/profile/status');
    const sheet = statusRoot(page);
    await sheet.getByRole('radio', { name: /^Работаю(?!,)/u }).check();
    const box = (await sheet.boundingBox())!;
    expect([box.x, box.width, box.y + box.height].map(Math.round)).toEqual([0, 390, 844]);
    await expect(sheet.getByRole('button', { name: 'Кто видит статус' })).toBeVisible();
    await expect(sheet.getByRole('link', { name: /До выхода: план/u })).toHaveAttribute(
      'href',
      /before-start$/u,
    );
    await expectGates(page);
    await sheet.getByRole('button', { name: 'Закрыть' }).click();
    await expect(page).toHaveURL(/\/app\/profile$/u);
  });

  test('сбой сохранения: строка на месте, выбор сохранён, повтор проходит', async ({ page }) => {
    const calls = await openCabinet(page, '/app/profile/status', { statusSaveFailures: 1 });
    const screen = statusRoot(page);
    await screen.getByRole('radio', { name: 'Присматриваюсь' }).check();
    await page.getByRole('button', { name: /^Сменить статус/u }).click();
    await expect(screen.getByRole('alert')).toContainText('Статус не сохранился');
    await expect(screen.getByRole('radio', { name: 'Присматриваюсь' })).toBeChecked();
    await page.getByRole('button', { name: /^Сменить статус/u }).click();
    await expect(page).toHaveURL(/\/app\/today$/u);
    expect(calls.statusPuts).toHaveLength(1);
  });
});

test.describe('B651: «Профиль» (s01)', () => {
  test('шапка, статус, опыт и «Остальное в резюме»; переходы; гейты', async ({ page }) => {
    test.skip((page.viewportSize()?.width ?? 0) < 768, 'на 390 своя разметка: profile-390.spec.ts');
    await openCabinet(page, '/app/profile');
    const screen = node(page, 's01');
    const head = screen.locator('.o13-me');
    await expect(head.locator('h2')).toHaveText('Мария Соколова');
    await expect(head.locator('span.avatar')).toHaveText('МС');
    await expect(head.locator('.who-rows')).toContainText('Живу в Москве');
    await expect(head.locator('.pill')).toHaveText('Ищу работу');
    const first = screen.locator('.tl > li').first();
    await expect(first.locator('b').first()).toHaveText('Руководитель продукта');
    await expect(first.locator('.co')).toContainText('FinCloud');
    await expect(screen.locator('#mx-rest')).toHaveText('Остальное в резюме');
    await expect(screen.locator('#mx-src')).toHaveText('Откуда опыт');
    await expect(page.locator('.b640 .is-primary:visible')).toHaveCount(
      await head.locator('.is-primary').count(),
    );
    await expectGates(page);

    await screen.getByRole('link', { name: 'Изменить запись: FinCloud' }).click();
    await expect(page).toHaveURL(/\/app\/profile\/experience\/exp-1$/u);
    await page.goBack();
    await node(page, 's01').getByRole('link', { name: 'Сменить статус' }).click();
    await expect(page).toHaveURL(/\/app\/profile\/status$/u);
  });

  test('B720: последняя ссылка экрана не под закреплённой панелью', async ({ page }) => {
    await openCabinet(page, '/app/profile', { aside: true });
    await expect(node(page, 's01').locator('.o13-me, .pf-m-id')).toBeVisible({ timeout: 15_000 });
    await page.setViewportSize({ width: page.viewportSize()?.width ?? 390, height: 569 });
    await expectLastActionReachable(page);
  });

  test('роли поиска, готовые резюме и вопрос о команде; гейты', async ({ page }) => {
    test.skip((page.viewportSize()?.width ?? 0) < 768, 'на 390 своя разметка: profile-390.spec.ts');
    await openCabinet(page, '/app/profile', { aside: true });
    const screen = node(page, 's01');
    await expect(screen.locator('.fork-r li')).toHaveText(['Руководитель разработки']);
    await expect(screen.getByRole('link', { name: 'Изменить роли' })).toHaveAttribute(
      'href',
      '/app/career',
    );
    await expect(screen.locator('.rr b')).toHaveText(['Руководитель разработки']);
    await expect(screen.locator('.plus-h')).toHaveText('Под вакансии · 14');
    await expect(screen.locator('.uv li')).toHaveCount(2);
    await expect(screen.getByRole('link', { name: 'Ещё 12' })).toBeVisible();
    await expectGates(page);

    await screen.getByRole('link', { name: 'Не указан размер команды' }).click();
    await expect(page).toHaveURL(/\/app\/profile\/question$/u);
  });

  test('профиль не загрузился: строка на месте и «Повторить»', async ({ page }) => {
    const calls = await openCabinet(page, '/app/profile', { resumeDown: true });
    const screen = node(page, 's01');
    await expect(screen.getByRole('alert')).toContainText(
      isNarrow(page) ? 'Профиль не загрузился' : 'Не удалось загрузить профиль.',
    );
    calls.resume.down = false;
    await screen.getByRole('button', { name: 'Повторить' }).click();
    await expect(screen.locator('#mx-name, .pf-m-name')).toBeVisible();
  });
});

test.describe('B651: «Проверка записей» (p06)', () => {
  test('«Верно» подтверждает запись на месте, «Исправить» ведёт в правку; гейты', async ({
    page,
  }) => {
    const calls = await openCabinet(page, '/app/profile/review');
    const screen = node(page, 'p06');
    await expect(screen.locator('.pw').first().locator('.pw-ok')).toHaveText('Подтверждено');
    if ((page.viewportSize()?.width ?? 0) >= 768) {
      // Д13: главное действие видно на первом экране, полоса у низа окна.
      // B811: в опыте разные должности — дальше выбор роли.
      const dock = screen.locator('.act-dock');
      const box = await dock.boundingBox();
      const next = await dock.getByRole('link', { name: 'Выбрать роль' }).boundingBox();
      expect(next?.x).toBe(box?.x);
      expect(Math.round((box?.y ?? 0) + (box?.height ?? 0))).toBe(page.viewportSize()?.height);
      await expect(dock.getByRole('link', { name: 'Выбрать роль' })).toBeInViewport();
    }
    const card = screen.locator('.pw').nth(1);
    await expect(card.locator('.pg-t')).toHaveText('Старший продуктовый менеджер');
    await expectGates(page);
    await card.getByRole('button', { name: 'Верно: Ozon' }).click();
    await expect(card.locator('.pw-ok')).toHaveText('Подтверждено');
    await expect(card.getByRole('button', { name: /Верно/u })).toHaveCount(0);
    expect(calls.confirmed).toEqual(['exp-2']);
    await card.getByRole('link', { name: 'Исправить: Ozon' }).click();
    await expect(page).toHaveURL(/\/app\/profile\/experience\/exp-2$/u);
  });
});

test.describe('B651: «Правка места работы» (p07)', () => {
  test('ошибки полей на месте, сохранение пишет запись и даёт отменить; гейты', async ({
    page,
  }) => {
    const calls = await openCabinet(page, '/app/profile/experience/exp-2');
    const screen = node(page, 'p07');
    await expect(screen.getByLabel('Компания')).toHaveValue('Ozon');
    await expect(screen.getByLabel('Начало')).toHaveValue('Январь 2019');
    await expectGates(page);

    await screen.getByLabel('Компания').fill('');
    await screen.getByLabel('Город').fill('Мсква');
    await savePlace(page).click();
    await expect(screen.getByText('Укажите компанию')).toBeVisible();
    await expect(screen.getByText('Нет в справочнике — выберите из списка')).toBeVisible();
    expect(calls.resumePuts).toHaveLength(0);

    await screen.getByLabel('Компания').fill('Озон Технологии');
    await screen.getByLabel('Город').fill('Мос');
    await screen.getByRole('option', { name: 'Москва' }).click();
    await screen.getByLabel(/Команда, человек/u).fill('12');
    await savePlace(page).click();
    await expect(page).toHaveURL(/\/app\/profile$/u);
    await expect(
      page.locator('.b640').getByText(isNarrow(page) ? 'Сохранено' : 'Место работы сохранено'),
    ).toBeVisible();
    const saved = calls.resumePuts[0].experience.find((entry) => entry.id === 'exp-2');
    expect(saved).toMatchObject({ employer: 'Озон Технологии', location: 'Москва', teamSize: 12 });

    await page.getByRole('button', { name: 'Отменить' }).click();
    await expect.poll(() => calls.resumePuts.length).toBe(2);
    const restored = calls.resumePuts[1].experience.find((entry) => entry.id === 'exp-2');
    expect(restored).toMatchObject({ employer: 'Ozon' });
  });

  test('B842: на 390 первой идёт должность; место удаляется и возвращается', async ({ page }) => {
    test.skip((page.viewportSize()?.width ?? 0) >= 768, 'только 390');
    const calls = await openCabinet(page, '/app/profile/experience/exp-2');
    const screen = node(page, 'p07');
    await expect(screen.locator('.pf-two label').first()).toHaveText('Должность');

    await screen.getByRole('button', { name: 'Удалить место работы' }).click();
    await expect(page).toHaveURL(/\/app\/profile$/u);
    expect(calls.resumePuts[0].experience.map((entry) => entry.id)).not.toContain('exp-2');

    await page.getByRole('button', { name: 'Отменить' }).click();
    await expect.poll(() => calls.resumePuts.length).toBe(2);
    expect(calls.resumePuts[1].experience.map((entry) => entry.id)).toContain('exp-2');
  });

  test('окончание раньше начала: ошибка периода; месяц выбирается в окне', async ({ page }) => {
    await openCabinet(page, '/app/profile/experience/exp-2');
    const screen = node(page, 'p07');
    await screen.getByLabel('Окончание').click();
    const dialog = page.getByRole('dialog', { name: 'Окончание' });
    await dialog.getByLabel('Год').fill('2017');
    await dialog.getByRole('button', { name: 'Готово' }).click();
    await savePlace(page).click();
    await expect(screen.getByText('Окончание раньше начала')).toBeVisible();
  });

  test('1440: удаление места из формы и «Отменить»', async ({ page }) => {
    test.skip(isNarrow(page), 'удаление есть в макете 1440');
    const calls = await openCabinet(page, '/app/profile/experience/exp-2');
    await node(page, 'p07').getByRole('button', { name: 'Удалить место работы' }).click();
    await expect(page).toHaveURL(/\/app\/profile$/u);
    expect(calls.resumePuts[0].experience.some((entry) => entry.id === 'exp-2')).toBe(false);
    await page.getByRole('button', { name: 'Отменить' }).click();
    await expect.poll(() => calls.resumePuts.length).toBe(2);
    expect(calls.resumePuts[1].experience.some((entry) => entry.id === 'exp-2')).toBe(true);
  });

  test('390 (g09): вкладки профиля и карточка «Опыт» с формой', async ({ page }) => {
    test.skip(!isNarrow(page), 'на 390 форма внутри карточки — макет g09');
    await openCabinet(page, '/app/profile/experience/exp-2');
    const screen = node(page, 'p07');
    await expect(screen.getByRole('navigation', { name: 'Разделы профиля' })).toBeVisible();
    await expect(screen.getByRole('heading', { name: 'Опыт' })).toBeVisible();
    await expect(screen.getByRole('form', { name: 'Правка места работы' })).toBeVisible();
  });

  test('записи нет: одна строка и путь в профиль', async ({ page }) => {
    await openCabinet(page, '/app/profile/experience/no-such');
    const screen = node(page, 'p07');
    await expect(screen.getByText('Такой записи в профиле нет')).toBeVisible();
    await screen.getByRole('link', { name: 'Открыть профиль' }).click();
    await expect(page).toHaveURL(/\/app\/profile$/u);
  });
});

test.describe('C2: правка образования и несохранённое на 1440 (g09z)', () => {
  test.beforeEach(({ page }) => {
    test.skip(isNarrow(page), 'на 390 свои экраны');
  });

  test('учёба правится на месте; сбой даёт «Повторить»; гейты', async ({ page }) => {
    const calls = await openCabinet(page, '/app/profile/education/edu-1', {
      resumeSaveFailures: 1,
    });
    const form = node(page, 'p07c').getByRole('form', { name: 'Правка образования' });
    await expect(form.getByLabel('Учебное заведение')).toHaveValue('НИУ ВШЭ');
    await expect(node(page, 'p07c').locator('.o13-me')).toBeVisible();
    await expectGates(page);

    await form.getByLabel('Направление').fill('Прикладная математика');
    await form.getByRole('button', { name: 'Сохранить образование' }).click();
    await expect(form.getByRole('alert')).toContainText('Образование не сохранилось.');
    await form.getByRole('button', { name: 'Повторить' }).click();
    await expect(page).toHaveURL(/\/app\/profile$/u);
    expect(calls.resumePuts).toHaveLength(1);
    expect(calls.resumePuts[0]).toMatchObject({
      education: [{ id: 'edu-1', qualification: 'Прикладная математика' }],
    });
  });

  test('место работы не сохранилось: строка и «Повторить»', async ({ page }) => {
    const calls = await openCabinet(page, '/app/profile/experience/exp-2', {
      resumeSaveFailures: 1,
    });
    const screen = node(page, 'p07');
    await savePlace(page).click();
    await expect(screen.getByRole('alert')).toContainText('Место работы не сохранилось.');
    await screen.getByRole('button', { name: 'Повторить' }).click();
    await expect(page).toHaveURL(/\/app\/profile$/u);
    expect(calls.resumePuts).toHaveLength(1);
  });
});

test.describe('B651: снимки для сверки с макетами', () => {
  const SCREENS: readonly (readonly [string, string])[] = [
    ['profile', '/app/profile'],
    ['profile-status', '/app/profile/status?status=working'],
    ['profile-review', '/app/profile/review'],
    ['profile-edit', '/app/profile/experience/exp-2'],
    ['profile-edu', '/app/profile/education/edu-1'],
  ];

  for (const [name, path] of SCREENS) {
    test(`снимки: ${name}`, async ({ page }, testInfo) => {
      test.skip(!SHOTS, 'снимки снимаются по запросу: B640_SHOTS=1');
      mkdirSync('.s13-shots', { recursive: true });
      const desktop = testInfo.project.name === 'desktop-1440';
      const widths = desktop ? [1440, 1176] : [390];
      await openCabinet(page, path);
      for (const theme of ['light', 'dark'] as const) {
        await page.evaluate((value) => window.localStorage.setItem('oq_b640_theme', value), theme);
        await page.goto(path, { waitUntil: 'domcontentloaded' });
        await expect(page.getByTestId('cabinet-b640')).toHaveAttribute('data-theme', theme);
        await expect(page.locator('.b640 .ls-skel, .b640 .ls-state')).toHaveCount(0);
        for (const width of widths) {
          await page.setViewportSize({ width, height: desktop ? 900 : 844 });
          await page.screenshot({
            path: `.s13-shots/${name}-${width}-${theme}.png`,
            fullPage: true,
          });
        }
      }
    });
  }
});
