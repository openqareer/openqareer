// C7: «Компании» на 1440 по макетам B813 v2. Данные повторяют макет, чтобы снимки сравнивались напрямую.
import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { mockSignedInCabinet } from '../fixtures/mockSignedInCabinet';
import { expectGates } from './gates';

const SHOTS = process.env.B640_SHOTS;
const LIST_PATH = '/app/vacancies/companies';
const KEY = 'a1b2c3d4e5f6a1b2c3d4e5f6';
const AT = '2026-11-27T09:00:00.000Z';

const company = (
  name: string,
  industry: string,
  location: string,
  vacancyCount: number,
  contactsCount: number,
  extra: Record<string, unknown> = {},
) => ({
  key:
    name === 'Ладога Логистик'
      ? KEY
      : Buffer.from(name).toString('hex').slice(0, 24).padEnd(24, '0'),
  name,
  location,
  industry,
  vacancyCount,
  contactsCount,
  contactsImportedAt: AT,
  want: false,
  nextStep: null,
  hasRecruiter: false,
  recruiterSearchStatus: 'idle',
  sources: [],
  vacancies: [],
  recruiters: [],
  relocation: null,
  ...extra,
});

const COMPANIES = [
  company('Гранд Ритейл', 'Розничная сеть', 'Москва', 4, 0),
  company('Ладога Логистик', 'Склады и доставка', 'Москва', 3, 2),
  company('Северный Терминал', 'Порт и терминалы', 'Санкт-Петербург', 2, 1),
  company('Альфа Девелопмент', 'Строительство', 'Москва', 2, 0),
  company('Сфера Софт', 'Учётные системы', 'удалённо', 1, 3),
];

const WANTS = [
  company('Карго Тех', 'Логистика', 'Москва', 1, 2, {
    want: true,
    wantStage: 'want',
    hasNewVacancies: true,
  }),
  company('Волна Маркет', 'Маркетплейсы', 'Москва', 2, 0, {
    want: true,
    wantStage: 'want',
    hasNewVacancies: true,
  }),
  company('Балтик Порт', 'Порты', 'Москва', 0, 1, {
    want: true,
    wantStage: 'waiting',
    nextStep: { text: 'написать знакомому', dueAt: null },
  }),
  company('Тракт Девелопмент', 'Строительство', 'Москва', 0, 0, { want: true, wantStage: 'path' }),
];

const vacancy = (
  id: string,
  title: string,
  salary: [number, number],
  percent: number,
  total: number,
  format: string,
  seen: string,
) => ({
  cluster: {
    id,
    canonicalTitle: title,
    canonicalCompany: 'Ладога Логистик',
    canonicalLocation: 'Москва',
    isRemote: false,
    workFormat: format,
    salary: { from: salary[0], to: salary[1], currency: 'RUR' },
    skills: [],
    descriptionSummary: '',
    primaryUrl: '',
    sources: [],
    firstObservedAt: seen,
    lastSeenAt: seen,
    status: 'active',
    vacanciesCount: 1,
  },
  explanation: {
    clusterId: id,
    roleMatch: 'target',
    matchingPoints: [],
    missingPoints: [],
    summary: '',
    calculatedAt: '',
    fitView: {
      state: 'ready',
      result: {
        status: 'assessed',
        dataState: 'known',
        coveragePercent: percent,
        coverage: { total },
      },
    },
  },
});

const person = (id: string, circle: 1 | 2 | 3, fields: Record<string, unknown>) => ({
  id,
  circle,
  name: null,
  roleTitle: null,
  evidence: null,
  vacancyId: 'cluster-0',
  platformMember: false,
  message: null,
  ...fields,
});

const PEOPLE = [
  person('p1', 1, {
    name: 'Денис Лавров',
    roleTitle: 'Руководитель складов',
    evidence: 'работали вместе в «Норд Строй» 2017–2020',
    nextStep: 'write_known_contact',
    message: { kind: 'known_contact', target: { contactId: 'c-denis' } },
  }),
  person('p2', 1, {
    name: 'Ирина Кольцова',
    roleTitle: 'HR-директор',
    nextStep: 'write_known_contact',
    message: { kind: 'known_contact', target: { contactId: 'c-irina' } },
  }),
  person('p3', 2, {
    evidence: 'знакомый Дениса Лаврова',
    platformMember: true,
    nextStep: 'ask_for_introduction',
  }),
  person('p4', 3, {
    name: 'Ольга Савина',
    roleTitle: 'Рекрутер вакансии руководителя проектного офиса',
    nextStep: 'cold_application',
    message: { kind: 'recruiter', target: { recruiterId: 'r-olga', vacancyId: 'cluster-0' } },
  }),
];

const DRAFT = {
  id: 'm1',
  kind: 'known_contact',
  text: 'Денис, привет! Вижу у вас в «Ладога Логистик» вакансию руководителя проектного офиса. Восемь лет веду проектный офис в «Норд Строй». Расскажешь, кто нанимает и что для них важно?',
  recipient: { name: 'Денис Лавров', linkedinUrl: null },
  createdAt: AT,
};

async function mock(page: Page, sent: string[] = []): Promise<void> {
  await mockSignedInCabinet(page, { cabinetB640: true });
  let want = true;
  await page.route('**/api/v1/candidate/b640/companies?*', (route) => {
    const query = new URL(route.request().url()).searchParams;
    const filter = query.get('filter') ?? 'all';
    const items = filter === 'recruiter' ? [] : COMPANIES;
    return route.fulfill({
      json: {
        data: {
          items,
          total: filter === 'recruiter' ? 0 : 132,
          offset: 0,
          limit: 20,
          sort: query.get('sort') ?? 'default',
          filter,
          filterCounts: { all: 132, want: 4, contacts: 3, recruiter: 18, relocation: 16 },
          linkedin: { status: 'connected', importedAt: AT, contactsImported: true },
          searchConsentGranted: false,
          relocation: false,
          city: query.get('city'),
          cities: [
            { name: 'Москва', count: 96 },
            { name: 'Санкт-Петербург', count: 21 },
          ],
        },
      },
    });
  });
  await page.route('**/api/v1/candidate/companies/wants?*', (route) =>
    route.fulfill({
      json: {
        data: {
          items: WANTS,
          total: 4,
          offset: 0,
          limit: 20,
          counts: { all: 4, new: 2, want: 2, path: 1, waiting: 1 },
          industries: [],
        },
      },
    }),
  );
  await page.route(`**/api/v1/candidate/b640/companies/${KEY}/people?*`, (route) =>
    route.fulfill({ json: { data: { items: PEOPLE, total: 4, offset: 0, nextOffset: null } } }),
  );
  await page.route(`**/api/v1/candidate/b640/companies/${KEY}?*`, (route) =>
    route.fulfill({
      json: {
        data: {
          company: { ...COMPANIES[1]!, industry: 'Склады и доставка для маркетплейсов', want },
          site: 'ladoga-log.ru',
          roleVacancies: [
            vacancy(
              'cluster-0',
              'Руководитель проектного офиса',
              [260000, 300000],
              86,
              7,
              'hybrid',
              AT,
            ),
            vacancy(
              'cluster-1',
              'Руководитель проектов запуска складов',
              [200000, 240000],
              75,
              8,
              'office',
              '2026-11-23T09:00:00.000Z',
            ),
          ],
          roleTotal: 2,
          roleNextOffset: null,
          otherVacancies: [],
          otherTotal: 0,
          applications: {},
        },
      },
    }),
  );
  await page.route('**/api/v1/candidate/companies/*/want', (route) => {
    want = route.request().method() !== 'DELETE';
    return route.fulfill({ json: { data: { ok: true } } });
  });
  // Письмо, одобрение и «отправлено» — заглушки: наружу ничего не уходит.
  await page.route('**/api/v1/candidate/b640/contact-messages', (route) =>
    route.fulfill({ json: { data: DRAFT } }),
  );
  await page.route('**/api/v1/candidate/b640/contact-messages/m1/*', (route) => {
    const step = new URL(route.request().url()).pathname.split('/').at(-1)!;
    sent.push(step);
    return route.fulfill({
      json: {
        data: {
          ...DRAFT,
          state: step === 'sent' ? 'sent' : 'approved',
          sentAt: AT,
          openUrl: null,
          variants: [],
          remaining: 3,
        },
      },
    });
  });
}

async function shot(page: Page, name: string): Promise<void> {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
}

/** Макет v2: от 1100 px и на телефоне (B821); между ними — companies.spec.ts. */
const isPhone = (width: number | undefined): boolean => (width ?? 1440) < 768;

test.describe('C7: «Компании» по макету v2', () => {
  test('список: строки, быстрые фильтры, окно фильтров, пустой результат', async ({ page }) => {
    await mock(page);
    await page.goto(LIST_PATH, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.cow-row')).toHaveCount(5, { timeout: 15_000 });
    // На 390 число компаний стоит только в переключателе.
    if (!isPhone(page.viewportSize()?.width)) {
      await expect(page.getByRole('heading', { name: '132 компании' })).toBeVisible();
    }
    await expect(page.getByRole('link', { name: 'Открыть: Ладога Логистик' })).toBeVisible();
    await shot(page, 'list');
    await expectGates(page);
    await page.getByRole('button', { name: 'Фильтры', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Фильтры' })).toBeVisible();
    await expect(page.getByRole('button', { name: /Показать 132 компании/u })).toBeVisible();
    await shot(page, 'filters');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: /^Рекрутер известен/u }).click();
    await expect(page.getByText('Таких компаний в подборке нет')).toBeVisible();
    await page.getByRole('button', { name: 'Снять: Рекрутер известен' }).click();
    await expect(page.locator('.cow-row')).toHaveCount(5);
  });

  test('«Хочу в компанию»: строки со статусом и переходом', async ({ page }) => {
    test.skip(isPhone(page.viewportSize()?.width), 'на 390 экран «Хочу» прежний');
    await mock(page);
    await page.goto(`${LIST_PATH}`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('link', { name: /Хочу в компанию/u }).click();
    await expect(page.locator('.cw-row')).toHaveCount(4, { timeout: 15_000 });
    await expect(page.getByRole('link', { name: 'Открыть: Балтик Порт' })).toBeVisible();
    await shot(page, 'wants');
    await expectGates(page);
  });

  test('карточка: шапка, таблица вакансий, связи; письмо открывается по кнопке', async ({
    page,
  }) => {
    const steps: string[] = [];
    await mock(page, steps);
    await page.goto(`${LIST_PATH}/${KEY}`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#co-name')).toHaveText('Ладога Логистик', { timeout: 15_000 });
    await expect(page.getByText('ladoga-log.ru')).toBeVisible();
    await expect(page.locator('.cow-person')).toHaveCount(4);
    // Черновик тратит квоту тарифа: без нажатия он не создаётся.
    await expect(page.locator('.cow-draft')).toHaveCount(0);
    await shot(page, 'card-closed');
    await expectGates(page);
    await page.getByRole('button', { name: 'Написать Денису' }).click();
    await expect(page.locator('.cow-draft textarea')).toHaveValue(/Денис, привет/u);
    await shot(page, 'card');
    await page.getByRole('button', { name: 'Я написал Денису' }).click();
    await expect(page.locator('.cow-person').first()).toContainText('писали');
    expect(steps).toEqual(['approve', 'sent']);
    const wantChip = page.getByRole('button', { name: 'Хочу в компанию' });
    await expect(wantChip).toHaveAttribute('aria-pressed', 'true');
    await wantChip.click();
    await expect(wantChip).toHaveAttribute('aria-pressed', 'false');
  });
});
