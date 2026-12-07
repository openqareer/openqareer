import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { mockSignedInCabinet } from '../fixtures/mockSignedInCabinet';
import { expectGates } from './gates';
import { expectLastActionReachable } from './lastActionReachable';

import { openCabinet, UNDELIVERED, type Mocks } from './todayFixture';

const SHOTS = process.env.B640_SHOTS;

const today = (page: Page) => page.locator('[data-b640-node="s03"]');
const feed = (page: Page) => page.locator('[data-b640-node="n01b"]');

/** Эти проверки — раскладка уже 1100 px; от 1100 «Сегодня» проверяет today-wide.spec.ts. */
const narrowOnly = () =>
  test.skip(({ viewport }) => (viewport?.width ?? 0) >= 1100, 'Раскладка уже 1100 px');

test.describe('B650: «Сегодня» нового кабинета', () => {
  narrowOnly();
  test('«Ищу работу»: статус, первое действие дня и остальные дела; гейты', async ({ page }) => {
    await openCabinet(page, '/app/today');
    const screen = today(page);
    await expect(screen.locator('.s5-prog')).toContainText('Статус: Ищу работу');
    await expect(screen.locator('.lead .lead-title')).toHaveText(
      'Напомнить компании Ozon про ответ',
    );
    await expect(screen.locator('.ev-row').first()).toBeVisible();
    await expect(screen.getByRole('heading', { name: 'Один вопрос о профиле' })).toBeVisible();
    await expect(page.locator('.b640 .is-primary:visible')).toHaveCount(1);
    await expectGates(page);

    await page.locator('.b640 a.is-primary:visible').click();
    await expect(page).toHaveURL(/\/app\/responses\/app-b232-1$/u);
  });

  test('«Сменить» ведёт к выбору статуса, у колокольчика число новых', async ({ page }) => {
    await openCabinet(page, '/app/today');
    await expect(page.locator('.b640 .bell:visible .dot')).toHaveText('2');
    await today(page).getByRole('link', { name: 'Сменить' }).click();
    await expect(page).toHaveURL(/\/app\/profile\/status$/u);
  });

  test('«Вернуть прежний»: статус возвращается на месте', async ({ page }) => {
    const calls = await openCabinet(page, '/app/today', { status: 'working', revert: true });
    const screen = today(page);
    await expect(screen.locator('.undo')).toContainText('Статус: Работаю');
    await expect(screen.getByRole('heading', { name: 'План на первые 90 дней' })).toBeVisible();
    await expect(screen.getByText('Ближайшая встреча')).toHaveCount(0);
    await screen.getByRole('button', { name: 'Вернуть прежний' }).click();
    await expect(screen.locator('.res-row')).toHaveText('Статус возвращён: Ищу работу');
    await expect(screen.locator('.s5-prog')).toContainText('Статус: Ищу работу');
    expect(calls.reverted).toBe(1);
  });

  test('«Меняю профессию»: требования роли, причина смены не показана; гейты', async ({ page }) => {
    await openCabinet(page, '/app/today', { status: 'changing_profession' });
    const screen = today(page);
    await expect(screen.locator('.lead-title')).toHaveText(
      '2 из 4 частых требований у вас уже есть',
    );
    await expect(screen.locator('.reqs .have li')).toHaveCount(2);
    await expect(screen.locator('.reqs .lack li')).toHaveCount(2);
    await expect(screen.getByText('Почему вы меняете профессию')).toHaveCount(0);
    await expectGates(page);
  });

  test('«Ищу, кем работать»: «Пропустить» убирает выбор роли, вакансии остаются главным', async ({
    page,
  }) => {
    await openCabinet(page, '/app/today', { status: 'choosing_role' });
    const screen = today(page);
    await expect(
      screen.locator('.lead').first().getByRole('button', { name: 'Пропустить' }),
    ).toBeVisible();
    await screen.getByRole('button', { name: 'Пропустить' }).click();
    await expect(screen.getByRole('button', { name: 'Пропустить' })).toHaveCount(0);
    await expect(screen.locator('.lead .lead-title')).toHaveText('Вакансии по этой роли');
    await page.reload();
    await expect(today(page).getByRole('button', { name: 'Пропустить' })).toHaveCount(0);
  });

  test('«Ищу, кем работать» и «Присматриваюсь» показывают вакансии с совпадением', async ({
    page,
  }) => {
    await openCabinet(page, '/app/today', { status: 'choosing_role' });
    await expect(today(page).locator('.lead-title')).toContainText('Ближе всего — роль');
    await expect(today(page).locator('.mod .rows .row').first()).toBeVisible();
    await expectGates(page);
  });

  test('день без дел: спокойная карточка с пояснением и «Смотреть вакансии» без залитой кнопки', async ({
    page,
  }) => {
    await openCabinet(page, '/app/today', { status: 'job_search', emptyDay: true });
    const idle = today(page).locator('.lead.is-idle');
    await expect(idle.getByRole('heading', { name: 'На сегодня дел нет' })).toBeVisible();
    await expect(idle).toContainText('Напишем, как только появятся новые вакансии по вашим ролям.');
    await expect(idle.getByRole('link', { name: 'Смотреть вакансии' })).toBeVisible();
    await expect(idle.locator('.is-primary')).toHaveCount(0);
  });

  test('ошибка чтения: строка на месте и «Повторить»', async ({ page }) => {
    await openCabinet(page, '/app/today', { statusFailures: 1 });
    const screen = today(page);
    await expect(screen.getByRole('alert')).toContainText('Не удалось загрузить «Сегодня».');
    await screen.getByRole('button', { name: 'Повторить' }).click();
    await expect(screen.locator('.s5-prog')).toBeVisible();
  });
});

test.describe('B650: «Сегодня» на данных в форме прода', () => {
  narrowOnly();
  test('первое дело, посты без служебной приписки, одна залитая кнопка; гейты', async ({
    page,
  }) => {
    await openCabinet(page, '/app/today', { prodDay: true });
    const screen = today(page);
    await expect(screen.locator('.lead .lead-title')).toHaveText(
      'Напомнить компании Snowflake про ответ',
    );
    await expect(screen.locator('.lead .lead-sub')).toContainText('ответа нет 47 дней');
    // Макет s03: в строке статуса пути откликов нет; итоги — только на t02 «Отклики закончились».
    await expect(screen.locator('.s5-prog')).toContainText('Статус:');
    await expect(screen.locator('.s5-prog')).not.toContainText('→');
    // Подробность лида — вакансия, как p.lead-text макета (B645 s03).
    await expect(screen.locator('.lead .lead-text')).toHaveText(
      'Director of Engineering, AI Functions',
    );
    await expect(screen.locator('.ev-row')).toHaveCount(2);
    await expect(screen.locator('#today-more')).toHaveText('Ещё 2 дела');
    await expect(screen.locator('.ev-row .row-sub')).toHaveText([
      'LinkedIn · черновик готов',
      'LinkedIn · черновик готов',
    ]);
    // Каждый пост открывает свой черновик (B645 s03).
    const posts = screen.locator('.ev-row a');
    await expect(posts.nth(0)).toHaveAttribute('href', '/app/profile/linkedin/posts?post=draft-1');
    await expect(posts.nth(1)).toHaveAttribute('href', '/app/profile/linkedin/posts?post=draft-2');
    await expect(screen.getByText('сам не опубликуется')).toHaveCount(0);
    await expect(page.locator('.b640 .is-primary:visible')).toHaveCount(1);
    await expectGates(page);
  });

  test('B720: последнее действие не под закреплённой панелью', async ({ page }) => {
    await openCabinet(page, '/app/today', { prodDay: true });
    await expect(page.locator('[data-b640-node="s03"] .lead')).toBeVisible({ timeout: 15_000 });
    await expectLastActionReachable(page);
    // Приёмка мерила и на низком окне: последнее действие у самой панели.
    await page.setViewportSize({ width: page.viewportSize()?.width ?? 390, height: 569 });
    await expectLastActionReachable(page);
  });

  test('первый ответ оборвался по ожиданию: экран дочитывает сам, ошибки нет', async ({ page }) => {
    await openCabinet(page, '/app/today', { prodDay: true, dayFailures: 1 });
    const screen = today(page);
    await expect(screen.locator('.lead .lead-title')).toHaveText(
      'Напомнить компании Snowflake про ответ',
    );
    await expect(screen.getByRole('alert')).toHaveCount(0);
  });

  test('три сбоя подряд: ошибка на месте, причина в консоли, «Повторить» читает заново', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    await openCabinet(page, '/app/today', { prodDay: true, dayFailures: 3 });
    const screen = today(page);
    await expect(screen.getByRole('alert')).toContainText('Не удалось загрузить дела на сегодня.');
    expect(errors.some((text) => text.includes('B640 «Сегодня»: не прочитали дела дня'))).toBe(
      true,
    );
    await screen.getByRole('button', { name: 'Повторить' }).click();
    await expect(screen.locator('.lead .lead-title')).toHaveText(
      'Напомнить компании Snowflake про ответ',
    );
  });
});

test.describe('B691: сигналы на «Сегодня»', () => {
  narrowOnly();
  const card = (page: Page) => today(page).locator('.route.why');

  test('«Присматриваюсь»: вопрос над колонками, факты в ⓘ, «Нет» и «Отменить ответ»; гейты', async ({
    page,
  }) => {
    const calls = await openCabinet(page, '/app/today', {
      status: 'looking',
      signal: 'started_search',
    });
    await expect(card(page)).toHaveClass(/col-wide/u);
    await expect(card(page).locator('.why-q')).toContainText(
      'Похоже, вы начали искать работу. Верно?',
    );
    await expect(card(page).locator('.why-q strong')).toHaveText('начали искать работу');
    // Макет s04: строки «Статус» над вопросом нет, «Верно» залитая, ведущая кнопка — контурная.
    await expect(page.locator('.s5-prog')).toHaveCount(0);
    await expect(card(page).getByRole('button', { name: 'Верно' })).toHaveClass(/is-primary/u);
    await expect(page.locator('#career-main .lead > .actions > .btn.is-primary')).toHaveCount(0);
    if (page.viewportSize()!.width >= 768) {
      await expect(card(page).locator('.why-body > .actions')).toHaveCSS('column-gap', '4px');
    }
    await card(page).getByRole('button', { name: 'Почему мы так думаем' }).click();
    await expect(card(page).getByRole('tooltip')).toContainText(
      '3 отклика за неделю, раньше 0 · Отправили сами, не автооткликами',
    );
    await page.keyboard.press('Escape');
    await expectGates(page);

    await card(page).getByRole('button', { name: 'Нет', exact: true }).click();
    await expect(card(page).locator('.res-row')).toContainText(
      'Хорошо, оставляем «Присматриваюсь»',
    );
    await expect(card(page).locator('.why-q')).toHaveCount(0);
    await card(page).getByRole('button', { name: 'Отменить ответ' }).click();
    await expect(card(page).locator('.why-q')).toBeVisible();
    expect(calls.answers).toEqual(['no', 'undo']);
  });

  test('390: ответы «Присматриваюсь» в нижней полосе по макету s04, содержимое не закрыто', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile-390', 'полоса только на телефоне');
    await openCabinet(page, '/app/today', { status: 'looking', signal: 'started_search' });
    const box = async (name: string) =>
      (await card(page).getByRole('button', { name, exact: true }).boundingBox())!;
    const [yes, no, later] = [await box('Верно'), await box('Нет'), await box('Не сейчас')];
    const width = page.viewportSize()!.width;
    // Макет s04 на 390: «Нет» слева, «Верно» справа на полширины, «Не сейчас» строкой выше справа.
    expect(Math.round(no.x)).toBe(16);
    expect(Math.round(yes.x + yes.width)).toBe(width - 16);
    expect(Math.round(yes.width)).toBe((width - 32) / 2);
    expect(Math.round(yes.y)).toBe(Math.round(no.y));
    expect(Math.round(later.x + later.width)).toBe(width - 16);
    expect(Math.round(later.y + later.height)).toBe(Math.round(yes.y));
    expect(yes.height).toBe(44);
    // B801: отступ полосы 8/16, фон и линия как в макете (--career-surface, --career-line-strong).
    const bar = page.locator('.route.why .why-body > .actions');
    await expect(bar).toHaveCSS('padding', '8px 16px');
    const tokens = await bar.evaluate((el) => {
      const probe = document.createElement('i');
      probe.style.cssText = 'color:var(--career-surface);outline-color:var(--career-line-strong)';
      el.append(probe);
      const { color, outlineColor } = getComputedStyle(probe);
      probe.remove();
      const { backgroundColor, borderTopColor } = getComputedStyle(el);
      return { color, outlineColor, backgroundColor, borderTopColor };
    });
    expect(tokens.backgroundColor).toBe(tokens.color);
    expect(tokens.borderTopColor).toBe(tokens.outlineColor);
    // Макет s04: «Верно» залитая.
    await expect(card(page).getByRole('button', { name: 'Верно' })).toHaveClass(/is-primary/u);
    // Полоса над нижней навигацией и при полной прокрутке не закрывает содержимое (урок s03).
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const covered = await page.evaluate(() => {
      const bar = document
        .querySelector('.route.why .why-body > .actions')!
        .getBoundingClientRect();
      const blocks = [...document.querySelectorAll('#career-main .page > *:not(.route.why)')];
      const last = blocks.at(-1)!.getBoundingClientRect();
      return last.bottom > bar.top + 0.5;
    });
    expect(covered).toBe(false);
  });

  test('390: при полосе сигнала главная кнопка экрана в потоке, полоса её не закрывает (B645-2)', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile-390', 'полоса только на телефоне');
    await openCabinet(page, '/app/today', { status: 'looking', signal: 'started_search' });
    await expect(card(page).getByRole('button', { name: 'Верно' })).toBeVisible();
    const lead = page.locator('#career-main .lead > .actions > .btn').first();
    await expect(lead).toBeVisible();
    // Макет s04 на 390: кнопка ведущего блока контурная, под списком на всю ширину, не в своей полосе.
    await expect(lead).not.toHaveClass(/is-primary/u);
    expect(await lead.evaluate((el) => getComputedStyle(el.parentElement!).position)).toBe(
      'static',
    );
    const width = page.viewportSize()!.width;
    const btn = (await lead.boundingBox())!;
    // B838: ведущий блок — карточка с полями 16 внутри страницы с полями 16.
    expect(Math.round(btn.x)).toBe(32);
    expect(Math.round(btn.width)).toBe(width - 64);
    await lead.scrollIntoViewIfNeeded();
    const reachable = await lead.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    });
    expect(reachable).toBe(true);
  });

  test('«Верно» ведёт к выбору статуса с предложением, сам статус не меняет', async ({ page }) => {
    const calls = await openCabinet(page, '/app/today', {
      status: 'looking',
      signal: 'started_search',
    });
    await card(page).getByRole('button', { name: 'Верно' }).click();
    await expect(page).toHaveURL(/\/app\/profile\/status\?status=job_search$/u);
    expect(calls.answers).toEqual(['yes']);
    expect(calls.reverted).toBe(0);
  });

  test('«Ищу работу»: вопрос о смене профессии в правой колонке, «Не сейчас» убирает его; гейты', async ({
    page,
  }) => {
    const calls = await openCabinet(page, '/app/today', { signal: 'changing_profession' });
    await expect(card(page)).not.toHaveClass(/col-wide/u);
    await expect(card(page).locator('.why-q strong')).toHaveText('Управление продуктом');
    await expect(page.locator('.b640 .is-primary:visible')).toHaveCount(1);
    await expectGates(page);
    await card(page).getByRole('button', { name: 'Не сейчас' }).click();
    await expect(card(page)).toHaveCount(0);
    expect(calls.answers).toEqual(['later']);
  });

  test('после «Нет» и перезагрузки ответ ещё можно отменить', async ({ page }) => {
    await openCabinet(page, '/app/today', { status: 'looking', signal: 'started_search' });
    await card(page).getByRole('button', { name: 'Нет', exact: true }).click();
    await expect(card(page).locator('.res-row')).toBeVisible();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(card(page).getByRole('button', { name: 'Отменить ответ' })).toBeVisible();
  });

  test('без сигнала вопроса на экране нет', async ({ page }) => {
    await openCabinet(page, '/app/today', { status: 'looking' });
    await expect(today(page).locator('.lead')).toBeVisible();
    await expect(card(page)).toHaveCount(0);
  });
});

test.describe('B650: «Все уведомления»', () => {
  test('события по дням, действие ведёт в раздел и отмечает прочитанным; гейты', async ({
    page,
  }) => {
    const calls = await openCabinet(page, '/app/notifications');
    const screen = feed(page);
    await expect(screen.locator('#nt-title')).toHaveText('2 новых');
    await expect(screen.locator('.np-group')).toHaveText(['Сегодня', 'Раньше']);
    await expect(screen.locator('.notif.unread')).toHaveCount(2);
    await expect(screen.locator('.notif .is-primary')).toHaveCount(1);
    await expectGates(page);

    await screen.locator('.notif').first().getByRole('link', { name: 'Открыть отклик' }).click();
    await expect(page).toHaveURL(/\/app\/responses\/app-1$/u);
    expect(calls.read).toHaveLength(1);
  });

  test('«Отметить всё прочитанным» обнуляет счётчик на месте', async ({ page }) => {
    const calls = await openCabinet(page, '/app/notifications');
    const screen = feed(page);
    await screen.getByRole('button', { name: 'Отметить всё прочитанным' }).click();
    await expect(screen.locator('#nt-title')).toHaveText('Новых нет');
    await expect(screen.locator('.notif.unread')).toHaveCount(0);
    await expect(screen.getByRole('button', { name: 'Отметить всё прочитанным' })).toHaveCount(0);
    expect(calls.readAll).toBe(1);
  });

  test('«Показать ещё 20» догружает следующую порцию', async ({ page }) => {
    await openCabinet(page, '/app/notifications', { hasMore: true });
    const screen = feed(page);
    await expect(screen.locator('.notif')).toHaveCount(4);
    await screen.getByRole('button', { name: 'Показать ещё 20' }).click();
    await expect(screen.locator('.notif')).toHaveCount(24);
    await expect(screen.getByRole('button', { name: 'Показать ещё 20' })).toHaveCount(0);
  });

  test('пусто: одна строка, настройки рядом', async ({ page }) => {
    await openCabinet(page, '/app/notifications', { notes: [] });
    const screen = feed(page);
    await expect(screen.locator('.np-empty-t')).toHaveText('Новых уведомлений нет');
    await screen.getByRole('link', { name: 'Настройки уведомлений' }).click();
    await expect(page).toHaveURL(/\/app\/account\/notifications$/u);
  });
});

test.describe('B650: флаг выключен', () => {
  test('прежний кабинет не читает статус и модули нового «Сегодня»', async ({ page }) => {
    const statusRequests: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('/candidate/status')) statusRequests.push(request.url());
    });
    await mockSignedInCabinet(page);
    await page.goto('/app', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('cabinet-b640')).toHaveCount(0);
    await page.waitForLoadState('networkidle');
    expect(statusRequests).toEqual([]);
  });
});

test.describe('B650 s05b: «События откликов»', () => {
  narrowOnly();
  test('недоставленный отклик — карточка в левой колонке с «Войти в hh.ru»', async ({ page }) => {
    await openCabinet(page, '/app/today', { responses: [UNDELIVERED] });
    const events = page.locator('.b640 section.re-today');
    await expect(events.locator('li.re-card')).toHaveCount(1);
    await expect(page.locator('.b640 .is-primary:visible')).toHaveCount(1);
    await expect(events.locator('.tag.miss')).toHaveText('Не доставлен');
    await expect(events.locator('.re-why')).toHaveText(
      'Руководитель платформы · Нужен вход в hh.ru',
    );
    await expect(events.getByRole('link', { name: 'Войти в hh.ru' })).toHaveAttribute(
      'href',
      '/app/account/connections',
    );
  });

  test('путь откликов в полосе статуса — между статусом и «Сменить», отклики читаются один раз', async ({
    page,
  }) => {
    let reads = 0;
    page.on('request', (request) => {
      if (/\/api\/v1\/candidate\/applications\?/u.test(request.url())) reads += 1;
    });
    const interview = {
      ...UNDELIVERED,
      id: 'r-arka',
      stage: 'interview',
      deliveryReceipt: null,
      deliveryReceiptRecordedAt: null,
      reachedStages: ['applied', 'interview'],
    };
    await openCabinet(page, '/app/today', { responses: [UNDELIVERED, interview] });
    const strip = page.locator('.b640 .s5-prog');
    await expect(strip.locator('.num')).toHaveText(
      'С 2 октября: 2 отклика → 1 интервью → 0 офферов',
    );
    await expect(strip.locator(':scope > *')).toHaveText([
      'Статус: Ищу работу',
      'С 2 октября: 2 отклика → 1 интервью → 0 офферов',
      'Сменить',
    ]);
    await expect(page.locator('.b640 section.re-today li.re-card')).toHaveCount(1);
    expect(reads).toBe(1);
  });

  test('откликов нет — строки пути нет', async ({ page }) => {
    await openCabinet(page, '/app/today');
    await expect(page.locator('.b640 .s5-prog')).toContainText('Статус: Ищу работу');
    await expect(page.locator('.b640 .s5-prog .num')).toHaveCount(0);
  });

  test('событий нет — блока нет', async ({ page }) => {
    await openCabinet(page, '/app/today');
    await expect(page.locator('.b640 .col').first()).toBeVisible();
    await expect(page.locator('.b640 section.re-today')).toHaveCount(0);
  });
});

test.describe('B650: снимки для сверки с макетами', () => {
  const SCREENS: readonly (readonly [string, string, Mocks])[] = [
    ['today-job-search', '/app/today', {}],
    ['today-response-events', '/app/today', { responses: [UNDELIVERED] }],
    ['today-after-change', '/app/today', { status: 'changing_profession', revert: true }],
    ['today-choosing-role', '/app/today', { status: 'choosing_role' }],
    ['today-looking', '/app/today', { status: 'looking' }],
    ['today-working', '/app/today', { status: 'working' }],
    ['today-prod-day', '/app/today', { prodDay: true }],
    ['today-signal-looking', '/app/today', { status: 'looking', signal: 'started_search' }],
    ['today-signal-job-search', '/app/today', { signal: 'changing_profession' }],
    ['notifications', '/app/notifications', { hasMore: true }],
    ['notifications-empty', '/app/notifications', { notes: [] }],
  ];

  for (const [name, path, mocks] of SCREENS) {
    test(`снимки: ${name}`, async ({ page }, testInfo) => {
      test.skip(!SHOTS, 'снимки снимаются по запросу: B640_SHOTS=1');
      mkdirSync('.s13-shots', { recursive: true });
      const desktop = testInfo.project.name === 'desktop-1440';
      const widths = desktop ? [1440, 1176] : [390];
      await openCabinet(page, path, mocks);
      for (const theme of ['light', 'dark'] as const) {
        await page.evaluate((value) => window.localStorage.setItem('oq_b640_theme', value), theme);
        await page.goto(path, { waitUntil: 'domcontentloaded' });
        await expect(page.getByTestId('cabinet-b640')).toHaveAttribute('data-theme', theme);
        await expect(page.locator('.b640 .ls-skel')).toHaveCount(0);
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
