// Сверка с макетами: как открыть в сборке состояние, снятое в макетах v2 (эталон: mockups.json).
// Фикстуры те же, что у e2e раздела. Состояния без фикстуры не перечислены: в таблице они «нет фикстуры».
import type { Page } from '@playwright/test';
import { openFootprint } from '../footprintFixture';
import {
  HISTORY_NOW,
  mockConnections,
  mockPhoto,
  mockProfileHistory,
  mockStatus,
} from './profilePages';
import { installDesktopApiTestBridge } from '../../../scripts/desktop-api-test-bridge.mjs';
import { mockSignedInCabinet } from '../../fixtures/mockSignedInCabinet';
import { matchedVacancyPage } from '../../fixtures/readabilityWorkspace';
import { mockPrep, PREP_NOW } from '../interviewFixture';
import { mockOffers } from '../offersFixture';
import { DIARY_PARITY_STATES } from './diaryStates';
import { INTERVIEW_PARITY_STATES } from './interviewStates';
import { LINKEDIN_PARITY_STATES } from './linkedinStates';
import { CHAT_COMPANY_PARITY_STATES } from './chatCompanyStates';
import { TODAY_START_PARITY_STATES } from './todayStartStates';
import { CAREER_VAC_PARITY_STATES } from './careerVacanciesStates';
import { openAccount } from '../accountFixture';
import { openCareer, type CareerOptions } from '../careerFixture';
import { CHANGING, WORKING } from '../careerStates';
import { openCabinet as openVacancies } from '../vacanciesFixture';
import { openV2Card } from '../vacancyV2Fixture';
import { openWideToday, type WideMocks } from '../todayWideFixture';
import {
  OLEG_CONNECTIONS,
  OLEG_INCOME,
  OLEG_PROFILE,
  OLEG_ROLES,
  OLEG_VERSIONS,
} from './olegProfile';
import { mockApply } from '../applyFixture';
import {
  mockResponses,
  responseFixtures,
  siteDraft,
  type ResponsesMockOptions,
} from '../responsesFixture';
import {
  RESPONSES_NOW,
  REVIEW_LOW_DATA,
  SPISOK_APPLICATIONS,
  SPISOK_APPROVED,
  SPISOK_FORMS,
  THREE_WEEKS_APPLICATIONS,
  THREE_WEEKS_AUTO,
  THREE_WEEKS_FORMS,
} from './responsesData';

export interface ParityState {
  /** Ключ эталона: файл макета и состояние. */
  readonly id: string;
  /** Корень замера: у макета и сборки одинаковый смысл (страница или панель). */
  readonly root: string;
  readonly open: (page: Page) => Promise<void>;
}

const SETTLE_MS = 1000;

async function settle(page: Page, ready: string): Promise<void> {
  await page.locator(ready).first().waitFor({ state: 'visible', timeout: 20_000 });
  await page.waitForTimeout(SETTLE_MS);
}

interface ListSetup {
  readonly applications: NonNullable<ResponsesMockOptions['applications']>;
  readonly auto: readonly string[];
  readonly approved: readonly string[];
  readonly forms: readonly object[];
  readonly automation: boolean;
  /** Раскрытый отклик: на 1440 макет показывает первую строку раскрытой. */
  readonly open?: string;
}

/** Список «Отклики» с отметками строк: авто, одобренное письмо, анкета в чате hh.ru. */
async function openList(page: Page, setup: ListSetup): Promise<void> {
  await page.clock.setFixedTime(RESPONSES_NOW);
  await mockResponses(page, { applications: setup.applications, automation: setup.automation });
  await page.route('**/api/v1/candidate/b640/responses/summary', (route) =>
    route.fulfill({
      json: { data: { autoApplicationIds: setup.auto, approvedLetterIds: setup.approved } },
    }),
  );
  await page.route('**/api/v1/candidate/hh-chat-questionnaires', (route) =>
    route.fulfill({ json: { data: setup.forms } }),
  );
  const wide = (page.viewportSize()?.width ?? 0) >= 768;
  const path = setup.open && wide ? `/app/responses/${setup.open}` : '/app/responses';
  await page.goto(path, { waitUntil: 'domcontentloaded' });
  await settle(page, '[data-b640-section]');
}

/** Окно отклика (макет apply.html): черновик «Руководитель проектного офиса» в «Ладога Логистик». */
const LADOGA_LETTER =
  'Здравствуйте! Восемь лет руковожу проектным офисом в «Норд Строй»: команда 40 человек, запустил учётную систему в трёх филиалах. У вас похожая задача: выстроить проектный офис в логистике. Готов рассказать, как мы это сделали.';

function ladoga(list: ReturnType<typeof responseFixtures>) {
  return list.map((item) =>
    item.id === 'a-draft'
      ? {
          ...item,
          vacancy: {
            ...(item.vacancy as object),
            title: 'Руководитель проектного офиса',
            company: 'Ладога Логистик',
          },
        }
      : item,
  );
}

const claim = (value: string | boolean) => ({
  value,
  memoryId: 'm',
  sourceMessageIds: [],
  reviewFlags: [],
});

function place(
  id: string,
  employer: string,
  title: string,
  start: string,
  end: string | null,
  bullets: string[],
) {
  return {
    id,
    title: claim(title),
    employer: claim(employer),
    location: claim('Москва'),
    startDate: claim(start),
    endDate: end ? claim(end) : null,
    current: claim(!end),
    description: null,
    bullets: bullets.map(claim),
  };
}

/** Резюме под вакансию из макета apply.html. */
const LADOGA_RESUME = {
  kind: 'targeted',
  targetRole: 'Руководитель проектного офиса',
  contact: {
    fullName: 'Олег Смирнов',
    email: 'oleg@example.test',
    phone: '+7 900 000-00-00',
    location: 'Москва',
    links: [],
  },
  about: null,
  experience: [
    place('1', 'Норд Строй', 'Руководитель проектного офиса', '2018', null, [
      'Портфель из 14 проектов, бюджет 1,2 млрд ₽',
      'Запуск складов и маршрутов: 3 объекта',
      'Учётная система в трёх филиалах',
    ]),
    place('2', 'Сфера Ритейл', 'Руководитель отдела закупок', '2011', '2018', [
      'Закупки и логистика для 40 магазинов',
    ]),
  ],
  education: [],
  skills: ['Логистика', 'Управление проектами', '1С:ERP', 'Бюджетирование'].map((name) => ({
    id: name,
    name,
  })),
  languages: [] as object[],
  unknowns: [],
};

/** Окно приложения: сессия hh.ru открыта, список резюме читается со страницы hh.ru. */
async function installHhApp(page: Page): Promise<void> {
  await page.addInitScript(installDesktopApiTestBridge);
  await page.addInitScript(() => {
    localStorage.setItem('openqareer_session_token', 'desktop-e2e-session');
    const list =
      '<a href="/resume/abc1">Руководитель проектного офиса</a><a href="/resume/abc2">Операционный директор</a>';
    (window as unknown as { __TAURI_INTERNALS__: Record<string, unknown> }).__TAURI_INTERNALS__ = {
      invoke: (command: string, args?: { request?: { url?: string } }) => {
        if (command === 'is_connector_session_open') return Promise.resolve(true);
        if (command === 'inspect_connector_session_page')
          return Promise.resolve({
            ready: true,
            url: 'https://hh.ru/applicant/resumes',
            signedInApplicant: true,
            login: false,
            otp: false,
            captcha: false,
          });
        if (command === 'read_connector_session_page')
          return Promise.resolve({
            ok: true,
            url: args?.request?.url,
            body: args?.request?.url?.includes('/resume/')
              ? '<div data-qa="resume-block-title-position">Руководитель проектного офиса</div>'
              : list,
          });
        return Promise.resolve(null);
      },
    };
  });
}

async function mockHhResumes(page: Page): Promise<void> {
  const selected = {
    id: 'abc1',
    title: 'Руководитель проектного офиса',
    text: 'Опыт',
    sections: {
      title: 'Руководитель проектного офиса',
      about: '',
      skills: ['Логистика', 'Управление проектами', '1С:ERP', 'Бюджетирование'],
      places: [
        {
          employer: 'Норд Строй',
          title: 'Руководитель проектного офиса',
          period: '2018 – сейчас',
          text: 'Портфель из 14 проектов, бюджет 1,2 млрд ₽.',
        },
      ],
    },
  };
  const snapshot = {
    resumes: [
      { id: 'abc1', title: selected.title },
      { id: 'abc2', title: 'Операционный директор' },
    ],
    selected,
    readAt: 'x',
  };
  await page.route('**/api/v1/candidate/hh/resumes*', (route) =>
    route.fulfill({ json: { data: snapshot } }),
  );
  await page.route('**/api/v1/candidate/hh/resumes/choice', (route) =>
    route.fulfill({ json: { data: snapshot } }),
  );
}

async function openApply(page: Page, site: boolean): Promise<void> {
  if (!site) await installHhApp(page);
  await page.clock.setFixedTime(RESPONSES_NOW);
  await mockApply(page, {
    questionnaire: true,
    mockupQuestions: site ? true : 'hh',
    letterFacts: ['f1', 'f2', 'f3'],
    withPath: !site,
    applications: ladoga(site ? siteDraft() : responseFixtures()),
  });
  await page.route('**/api/v1/candidate/vacancies/*/pitch', (route) =>
    route.fulfill({
      json: {
        data: {
          vacancyId: 'cluster-a-draft',
          emailPitch: { subject: 'Отклик', body: LADOGA_LETTER },
          linkedInNote: LADOGA_LETTER,
          contactMessage: LADOGA_LETTER,
          atsCoverLetter: LADOGA_LETTER,
          usedEvidenceIds: ['f1', 'f2', 'f3'],
          language: 'ru',
          resumeAvailable: true,
          resumeKind: 'master',
          generatedAt: RESPONSES_NOW.toISOString(),
        },
      },
    }),
  );
  const fact = (id: string, statement: string, confirmed: boolean) => ({
    id,
    kind: 'fact',
    domain: 'outcome',
    statement,
    confidence: confirmed ? 'candidate-confirmed' : 'candidate-reported',
    sourceMessageIds: [],
  });
  const memory = [
    fact('f1', 'Руководил проектным офисом в «Норд Строй» с 2018 года', true),
    fact('f2', 'В команде было 40 человек', true),
    fact('f3', 'Запустил учётную систему в трёх филиалах', false),
  ];
  await page.route('**/api/v1/candidate/me?memoryOffset=*', (route) =>
    route.fulfill({ json: { data: { candidate: { id: 'c1' }, memory, turns: [] } } }),
  );
  const variant = (position: number) => ({
    id: `variant-${position}`,
    position,
    text: LADOGA_LETTER,
    wish: { chips: [], text: '' },
    createdAt: RESPONSES_NOW.toISOString(),
    payload: { emailPitch: { subject: 'Отклик', body: LADOGA_LETTER }, usedEvidenceIds: [] },
  });
  await page.route('**/api/v1/candidate/vacancies/*/resume-edits', (route) =>
    route.fulfill({ json: { data: { edits: [], lang: 'ru' } } }),
  );
  await page.route('**/api/v1/candidate/vacancies/*/letter-resume', (route) =>
    route.fulfill({ json: { data: { ready: true, versionId: 'v-1' } } }),
  );
  await page.route('**/api/v1/candidate/resume/versions/v-1', (route) =>
    route.fulfill({
      json: {
        data: {
          version: {
            id: 'v-1',
            title: 'Руководитель проектного офиса',
            revision: 1,
            snapshot: { document: LADOGA_RESUME },
          },
          currentMasterRevision: 'r',
        },
      },
    }),
  );
  await page.route('**/api/v1/candidate/text-variants**', (route) =>
    route.fulfill({ json: { data: { variants: [variant(1), variant(2)], remaining: 1 } } }),
  );
  if (!site) await mockHhResumes(page);
  await page.goto('/app/responses/a-draft/letter', { waitUntil: 'domcontentloaded' });
  await settle(page, '[data-b640-node="o02"]');
}

function openThreeWeeks(page: Page): Promise<void> {
  return openList(page, {
    applications: THREE_WEEKS_APPLICATIONS,
    auto: THREE_WEEKS_AUTO,
    approved: [],
    forms: THREE_WEEKS_FORMS,
    automation: true,
    open: 'w-ladoga',
  });
}

async function responses(
  page: Page,
  options: Parameters<typeof mockResponses>[1],
  path = '/app/responses',
): Promise<void> {
  await mockResponses(page, options);
  await page.goto(path, { waitUntil: 'domcontentloaded' });
  await settle(page, '[data-b640-section]');
}

async function offers(
  page: Page,
  path: string,
  node: string,
  options: Parameters<typeof mockOffers>[1] = {},
): Promise<void> {
  await mockOffers(page, options);
  await page.goto(path, { waitUntil: 'domcontentloaded' });
  await settle(page, `[data-b640-node="${node}"]`);
}

/** Запросы Профиля, которых общий мок кабинета не отдаёт: статус, доход, версии резюме, файл-источник. */
async function mockOlegExtras(page: Page): Promise<void> {
  const json = (data: unknown) => ({ json: { data } });
  await page.route('**/api/v1/candidate/status', (route) =>
    route.fulfill(
      json({
        current: { status: 'job_search', title: 'Ищу работу', targetProfession: null },
        statuses: [],
        history: [],
        revert: null,
      }),
    ),
  );
  await page.route('**/api/v1/candidate/profile/income', (route) =>
    route.fulfill(json(OLEG_INCOME)),
  );
  await page.route('**/api/v1/candidate/resume/versions**', (route) =>
    route.fulfill(json(OLEG_VERSIONS)),
  );
  // Число страниц PDF под роль приходит отдельным запросом и дописывает строку резюме.
  await page.route('**/api/v1/candidate/resume-builder/pages', (route) =>
    route.fulfill(json({ pages: 2 })),
  );
}

/** «Профиль»: роли ячейками, как в profile-390.spec. */
async function profile(
  page: Page,
  path = '/app/profile',
  prepare?: (page: Page) => Promise<void>,
): Promise<void> {
  await mockSignedInCabinet(page, {
    cabinetB640: true,
    careerDiary: OLEG_PROFILE,
    vacancyTotal: 260,
    accountConnections: OLEG_CONNECTIONS as never,
  });
  await mockOlegExtras(page);
  await page.route('**/api/v1/candidate/campaign', (route) =>
    route.fulfill({
      json: {
        data: {
          roles: { value: OLEG_ROLES, origin: 'explicit' },
          regions: { value: [], origin: 'default' },
        },
      },
    }),
  );
  await prepare?.(page);
  await page.goto(path, { waitUntil: 'domcontentloaded' });
  await settle(page, '[data-testid="cabinet-b640"] h1');
}

/** «Профиль», «Опыта нет» (e01): резюме без мест работы, учёбы и навыков. */
async function profileEmpty(page: Page): Promise<void> {
  await mockSignedInCabinet(page, {
    cabinetB640: true,
    careerDiary: {
      ...OLEG_PROFILE,
      profileExperiences: [],
      profileDraft: {
        ...OLEG_PROFILE.profileDraft,
        skills: [],
        education: [],
        courses: [],
        projects: [],
        recommendations: [],
        achievements: [],
        languages: [],
      },
    },
    vacancyTotal: 260,
    accountConnections: OLEG_CONNECTIONS as never,
  });
  await mockOlegExtras(page);
  await page.route('**/api/v1/candidate/campaign', (route) =>
    route.fulfill({
      json: {
        data: {
          roles: { value: [], origin: 'explicit' },
          regions: { value: [], origin: 'default' },
        },
      },
    }),
  );
  await page.goto('/app/profile', { waitUntil: 'domcontentloaded' });
  await settle(page, '[data-testid="cabinet-b640"] h1');
}

const QUOTA_END = '2027-01-03T09:00:00.000Z';

const FACT_ID = 'm-budget';

/**
 * Запись памяти на проверку и ссылка «Открыть в профиле» под ответом: в макете
 * разговор показывает их, и без них сверка не видит «Верно», «Исправить», «Не нужно».
 */
async function mockConsultantFacts(
  page: Page,
  feed: readonly { id: string; role: string; content: string }[],
): Promise<void> {
  const memory = [
    {
      id: FACT_ID,
      kind: 'fact',
      domain: 'outcome',
      statement: 'Северный Терминал: бюджет 140 млн ₽ в год',
      confidence: 'candidate-reported',
      sourceMessageIds: ['u1'],
      sensitive: false,
      status: 'proposed',
    },
  ];
  await page.route('**/api/v1/candidate/me?memoryOffset=*', (route) =>
    route.fulfill({
      json: {
        data: {
          candidate: { id: 'candidate-1', dataClass: 'synthetic', locale: 'ru-RU' },
          messages: [],
          memory,
          turns: [],
        },
        meta: { memory: { nextOffset: null }, turns: { nextOffset: null } },
      },
    }),
  );
  await page.route('**/api/v1/candidate/consultant/current**', (route) =>
    route.fulfill({
      json: {
        data: {
          id: 'current',
          stage: 'today',
          startedAt: '2026-12-01T10:00:00.000Z',
          closedAt: null,
          messages: feed.map((item) => ({ ...item, createdAt: '2026-12-01T10:00:00.000Z' })),
          replies: [{ messageId: 'a1', actions: ['profile'], memoryIds: [FACT_ID] }],
          analysisPending: false,
        },
      },
    }),
  );
}

/** Консультант: тариф и тема разговора, как в consultant-dialog-states.spec. */
async function consultant(
  page: Page,
  consultation: Record<string, unknown>,
  withFeed: boolean,
): Promise<void> {
  await mockSignedInCabinet(page, { cabinetB640: true });
  const feed = withFeed
    ? [
        { id: 'u1', role: 'user', content: 'Что с Карго Тех?' },
        { id: 'a1', role: 'assistant', content: 'Не хватает опыта управления бюджетом.' },
      ]
    : [];
  await page.route('**/api/v1/candidate/me/messages**', (route) =>
    route.fulfill({ json: { data: feed, meta: { nextOffset: null } } }),
  );
  if (withFeed) await mockConsultantFacts(page, feed);
  await page.route('**/api/v1/candidate/billing/quotas', (route) =>
    route.fulfill({
      json: {
        data: {
          plan: 'standard',
          unlimited: false,
          quotas: [],
          fitPercentLimit: null,
          period: { startedAt: '2026-12-01T00:00:00.000Z', endsAt: QUOTA_END },
          consultation: { ...consultation, resetsAt: QUOTA_END },
        },
      },
    }),
  );
  await page.goto('/app/consultant', { waitUntil: 'domcontentloaded' });
  await settle(page, '.b640 aside.panel-col .cmp-line');
}

async function career(page: Page, options: CareerOptions): Promise<void> {
  await openCareer(page, '/app/career', options);
  await settle(page, '[data-b640-node]');
}

const MOCK_VACANCIES = [
  ['Руководитель проектного офиса', 'Ладога Логистик', 260, 300, 'Москва', '2026-11-27', 6, 7],
  ['Операционный директор', 'Северный Терминал', 350, 420, 'Санкт-Петербург', '2026-11-26', 9, 11],
  ['Руководитель PMO', 'Альфа Девелопмент', 240, 280, 'Москва', '2026-11-25', 7, 9],
] as const;

type MockRow = readonly [string, string, number, number, string, string, number, number, string?];

/** Строки пула из макета: первые по порядку, остальные — «роль · N» с типовой зарплатой. */
function mockItemsMap(
  rows: readonly MockRow[],
  roles: readonly string[],
): NonNullable<Parameters<typeof openVacancies>[2]>['itemsMap'] {
  return (items) =>
    items.map((item, index) => {
      const row = rows[index];
      const [title, company, from, to, city, day, matched, total, currency] = row ?? [
        roles[index % roles.length]!,
        item.cluster.canonicalCompany,
        300,
        380,
        'Москва',
        '2026-11-20',
        5,
        8,
      ];
      const at = `${day}T09:00:00.000Z`;
      return {
        ...item,
        cluster: {
          ...item.cluster,
          canonicalTitle: row ? title : `${title} · ${index + 1}`,
          canonicalCompany: company,
          canonicalLocation: city,
          isRemote: true,
          salary: { from: from * 1000, to: to * 1000, currency: currency ?? '₽' },
          firstObservedAt: at,
          lastSeenAt: at,
        },
        explanation: {
          ...item.explanation,
          requirements: { matched, total },
          matchingCount: matched,
        },
      };
    });
}

const SAVED_VACANCIES = [
  ['Операционный директор', 'Северный Терминал', 350, 420, 'Санкт-Петербург', '2026-11-26', 9, 11],
  ['Руководитель проектов внедрения', 'Сфера Софт', 220, 260, 'Удалённо', '2026-11-24', 5, 7],
  ['Head of PMO', 'Медитерра Шиппинг', 4, 5, 'Кипр, Лимасол', '2026-11-23', 6, 9, '€'],
] as const satisfies readonly MockRow[];

/** «Вакансии» макета: 260 в подборке, «Роли · 2», Москва и удалённо, от 250 тыс. ₽, три первые вакансии v2. */
async function vacanciesV2(page: Page, path: string): Promise<void> {
  const roles = ['Руководитель проектного офиса', 'Операционный директор'];
  await openVacancies(page, path, {
    total: 260,
    skillGap: 0,
    campaignRoles: roles,
    initialFilters: {
      roles,
      regions: [],
      remoteOnly: false,
      selectedLocations: ['Москва'],
      locationRemote: false,
      salaryMinimum: 250_000,
      salaryCurrency: 'RUB',
    },
    itemsMap: mockItemsMap(MOCK_VACANCIES, roles),
  });
  // Число подборки появляется, когда пул дочитан: ждём его, но состояние снимаем и без него.
  await page
    .locator('#list-title')
    .first()
    .waitFor({ state: 'visible', timeout: 15_000 })
    .catch(() => undefined);
  await settle(page, '[data-b640-node]');
}

/** Фильтры макета «Где: Москва, удалённо из России» и «От 250 тыс. ₽»: ставятся в листе, как их ставит кандидат. */
async function pickMockFilters(page: Page): Promise<void> {
  await page
    .getByRole('button', { name: /Все фильтры/u })
    .first()
    .click();
  const sheet = page.getByRole('dialog');
  await sheet.waitFor({ state: 'visible', timeout: 15_000 });
  const press = (name: RegExp) =>
    sheet
      .getByRole('button', { name })
      .first()
      .click({ timeout: 4000 })
      .catch(() => undefined);
  await press(/^Москва/u);
  await press(/^Удалённо/u);
  await press(/^Из России/u);
  await sheet
    .locator('input.vw-input')
    .last()
    .fill('250000', { timeout: 4000 })
    .catch(() => undefined);
  await page.waitForTimeout(400);
}

const json = (data: unknown) => ({ json: { data } });
const SESSION_BASE = {
  createdAt: '2026-11-20T09:00:00.000Z',
  expiresAt: '2027-01-10T09:00:00.000Z',
};

/** Аккаунт Олега из макета account.html: 2FA, Touch ID, два устройства, подключено, обновления, валюта. */
async function mockOlegAccount(page: Page): Promise<void> {
  const account = {
    username: 'oleg.smirnov',
    email: 'oleg.smirnov@mail.ru',
    displayName: 'Олег Смирнов',
    profile: {
      headline: null,
      location: 'Москва',
      workMode: 'remote',
      timezone: 'Europe/Moscow',
      updatedAt: '2026-11-20T09:00:00.000Z',
    },
    sessions: [
      {
        id: '0123456789abcdef',
        current: true,
        deviceLabel: 'MacBook · приложение openqareer',
        lastSeenAt: new Date().toISOString(),
        ...SESSION_BASE,
      },
      {
        id: 'fedcba9876543210',
        current: false,
        deviceLabel: 'iPhone · Safari',
        lastSeenAt: '2026-12-09T21:40:00.000Z',
        ...SESSION_BASE,
      },
    ],
  };
  await page.route('**/api/v1/account', (route) => route.fulfill(json(account)));
  await page.route('**/api/v1/account/two-factor', (route) =>
    route.fulfill(json({ enabled: true, backupCodesLeft: 8 })),
  );
  await page.route('**/api/v1/account/passkeys', (route) =>
    route.fulfill(
      json({
        passkeys: [
          {
            id: 'pk-1',
            deviceLabel: 'MacBook · приложение openqareer',
            createdAt: '2026-11-21T09:00:00.000Z',
            lastUsedAt: null,
          },
        ],
      }),
    ),
  );
  await page.route('**/api/v1/candidate/b640/app-preferences', (route) =>
    route.fulfill(json({ theme: 'system', moneyCurrency: 'RUB', linkedinImportProfile: true })),
  );
  // Макет g34: hh.ru и LinkedIn подключены, Telegram — нет.
  const linked = (platform: string, factCount: number) => ({
    platform,
    available: true,
    capabilities: [platform === 'hh' ? 'resume_read' : 'profile_read'],
    importsCareerHistory: true,
    status: 'connected',
    accessMode: 'native_session_snapshot',
    connectedAt: '2026-11-10T09:00:00.000Z',
    lastImportedAt: '2026-12-10T06:12:00.000Z',
    factCount,
  });
  await page.route('**/api/v1/candidate/connections**', (route) =>
    route.fulfill(json([linked('hh', 12), linked('linkedin', 8)])),
  );
  await page.route('**/api/v1/candidate/account/deletion', (route) => route.fulfill(json(null)));
}

async function account(page: Page, path: string): Promise<void> {
  await openAccount(page, path, { before: mockOlegAccount, plan: 'free' });
  await settle(page, '.b640 .page.set-page');
}

const ROLE = 'Руководитель разработки';
const ACCOUNT_PAGES: readonly (readonly [string, string])[] = [
  ['razdely', '/app/account'],
  ['podklyucheniya', '/app/account/connections'],
  ['uvedomleniya', '/app/account/notifications'],
  ['bezopasnost', '/app/account/security'],
  ['dannye', '/app/account/data'],
  ['podpiska', '/app/account/billing'],
  ['prilozhenie', '/app/account/app'],
];

/** Три новые вакансии макета today.html и «Все 260 вакансий»: подбор отдаёт общую фикстуру с этими названиями. */
const TODAY_VACANCIES = [
  ['Операционный директор', 'Гранд Ритейл'],
  ['Руководитель проектов внедрения', 'Карго Софт'],
  ['Head of PMO', 'Медитерра Шиппинг'],
] as const;

const TODAY_CABINET_VACANCIES = {
  vacancyTotal: 260,
  vacancyItemsMap: (items: ReturnType<typeof matchedVacancyPage>['data']) =>
    items.map((item, index) => {
      const named = TODAY_VACANCIES[index];
      return named
        ? {
            ...item,
            cluster: { ...item.cluster, canonicalTitle: named[0], canonicalCompany: named[1] },
          }
        : item;
    }),
};

/** Места работы из макета w2: чипы «Проектный офис, «Норд Строй» · 8 лет». */
const TODAY_EXPERIENCE = [
  {
    id: 'te-1',
    chronologyMemoryId: 'o-r1',
    title: 'Проектный офис',
    employer: 'Норд Строй',
    startDate: '2018-12',
    current: true,
    bulletMemoryIds: [],
  },
  {
    id: 'te-2',
    chronologyMemoryId: 'o-r2',
    title: 'Закупки',
    employer: 'Сфера Ритейл',
    startDate: '2011-01',
    endDate: '2018-01',
    current: false,
    bulletMemoryIds: [],
  },
];

/** Резюме с этими местами и 140 вакансий по названной роли: данные макета w1–w2. */
const TODAY_CABINET = {
  vacancyTotal: 140,
  careerDiary: { overview: {}, goals: [], workplace: null, profileExperiences: TODAY_EXPERIENCE },
};

/** «Сегодня»: вопросы статуса; открываются сменой статуса и пустыми ролями поиска. */
const TODAY_PROMPTS: readonly (readonly [string, WideMocks])[] = [
  ['znayu-rol', { searchRoles: [], cabinet: TODAY_CABINET }],
  ['ne-znayu', { status: 'choosing_role', searchRoles: [], cabinet: TODAY_CABINET }],
  ['smena', { status: 'changing_profession', cabinet: TODAY_CABINET }],
  ['rastu', { status: 'working', cabinet: TODAY_CABINET }],
];

/** В макете w1 роль уже названа и кнопка показывает число вакансий. */
async function fillRole(page: Page): Promise<void> {
  const field = page.locator('#td-role');
  if ((await field.count()) === 0) return;
  await field.fill('Руководитель проектного офиса');
  await page.getByRole('button', { name: /Показать 140 вакансий/u }).waitFor();
}

export const PARITY_STATES: readonly ParityState[] = [
  ...DIARY_PARITY_STATES,
  ...INTERVIEW_PARITY_STATES,
  ...LINKEDIN_PARITY_STATES,
  ...CHAT_COMPANY_PARITY_STATES,
  ...TODAY_START_PARITY_STATES,
  ...CAREER_VAC_PARITY_STATES,
  ...ACCOUNT_PAGES.map(([name, path]): ParityState => ({
    id: `account#${name}`,
    root: 'main',
    open: (p) => account(p, path),
  })),
  {
    id: 'tariffs#tarify',
    root: 'main',
    open: async (p) => {
      await mockSignedInCabinet(p, { cabinetB640: true, billing: { initialPlan: 'basic' } });
      await p.goto('/app/tariffs', { waitUntil: 'domcontentloaded' });
      await settle(p, '.b640 [data-b640-node="t01"]');
    },
  },
  { id: 'career#smena', root: 'main', open: (p) => career(p, CHANGING) },
  { id: 'career#rost', root: 'main', open: (p) => career(p, WORKING) },
  {
    id: 'career#pusto',
    root: 'main',
    open: (p) => career(p, { status: 'choosing_role', searchRoles: [] }),
  },
  {
    id: 'career#rol-vybrana',
    root: 'main',
    open: (p) => career(p, { status: 'choosing_role', searchRoles: [ROLE] }),
  },
  {
    id: 'vacancies#podborka',
    root: 'main',
    open: async (p) => {
      await vacanciesV2(p, '/app/vacancies');
      await pickMockFilters(p);
      await p.getByRole('button', { name: 'Закрыть фильтры' }).click();
      await p.waitForTimeout(500);
    },
  },
  {
    id: 'vacancies#filtry',
    root: 'main',
    open: async (p) => {
      await vacanciesV2(p, '/app/vacancies');
      await pickMockFilters(p);
      await settle(p, '[role="dialog"] h2');
    },
  },
  {
    id: 'vacancies#po-roli',
    root: 'main',
    open: async (p) => {
      await vacanciesV2(p, '/app/vacancies');
      await p
        .getByRole('button', { name: /^Раскрыть:/u })
        .first()
        .click();
      await p.waitForTimeout(600);
    },
  },
  {
    id: 'vacancies-saved#sohranennye',
    root: 'main',
    open: async (p) => {
      await openVacancies(p, '/app/vacancies/saved', {
        total: 260,
        savedNames: SAVED_VACANCIES.map(([title, company]) => ({ title, company })),
        itemsMap: mockItemsMap(SAVED_VACANCIES, []),
      });
      await settle(p, '.vt-wrap .vr, .vt-wrap tbody tr, .vt-wrap li');
    },
  },
  {
    id: 'today#posle-otklika',
    root: 'main',
    open: async (p) => {
      await openWideToday(p, { cabinet: TODAY_CABINET_VACANCIES });
      await settle(p, '[data-b640-node="s03"] h2');
    },
  },
  ...TODAY_PROMPTS.map(([name, mocks]): ParityState => ({
    id: `today#${name}`,
    root: 'main',
    open: async (p) => {
      await openWideToday(p, mocks);
      await settle(p, '[data-b640-node="s03"] h2');
      await fillRole(p);
    },
  })),
  { id: 'profile#obychnyj', root: 'main', open: profile },
  { id: 'profile#opyta-net', root: 'main', open: profileEmpty },
  {
    id: 'profile#status',
    root: 'main',
    open: async (p) => {
      await profile(p, '/app/profile/status', mockStatus);
      await p
        .locator('.mx-opt[data-status="working"]')
        .click({ timeout: 8000 })
        .catch(() => undefined);
      await p.waitForTimeout(800);
    },
  },
  { id: 'profile#foto', root: 'main', open: (p) => profile(p, '/app/profile/photo', mockPhoto) },
  { id: 'profile#mesto', root: 'main', open: (p) => profile(p, '/app/profile/experience/exp-1') },
  {
    id: 'profile-history#istoriya',
    root: 'main',
    open: async (p) => {
      await p.clock.setFixedTime(HISTORY_NOW);
      await profile(p, '/app/profile/history', mockProfileHistory);
    },
  },
  {
    id: 'profile-links#svyazi',
    root: 'main',
    open: async (p) => {
      await profile(p, '/app/profile/connections', mockConnections);
      await p.getByRole('button', { name: 'Написать' }).first().click();
      await p.waitForTimeout(500);
    },
  },
  {
    id: 'profile-web#obzor',
    root: 'main',
    open: async (p) => {
      await openFootprint(p, '/app/profile/footprint', 'ready');
      await settle(p, '[data-b640-node]');
    },
  },
  {
    id: 'career#rol-ne-vybrana',
    root: 'main',
    open: async (p) => {
      await openCareer(p, '/app/career');
      await settle(p, '[data-b640-node]');
    },
  },
  {
    id: 'vacancy#vakansiya',
    root: 'main',
    open: async (p) => {
      await openV2Card(p);
      await settle(p, '.vc2-head');
    },
  },
  {
    id: 'responses#spisok',
    root: 'main',
    open: (p) =>
      openList(p, {
        applications: SPISOK_APPLICATIONS,
        auto: [],
        approved: SPISOK_APPROVED,
        forms: SPISOK_FORMS,
        automation: false,
        open: 'r-ladoga',
      }),
  },
  {
    id: 'responses#tri-nedeli',
    root: 'main',
    open: (p) => openThreeWeeks(p),
  },
  {
    id: 'responses#po-ploshchadkam',
    root: 'main',
    open: async (p) => {
      await openThreeWeeks(p);
      const sources = p.getByText('По площадкам').first();
      if (await sources.isVisible()) await sources.click();
    },
  },
  { id: 'responses#pusto', root: 'main', open: (p) => responses(p, { applications: [] }) },
  {
    id: 'responses#razbor',
    root: 'main',
    open: async (p) => {
      await p.clock.setFixedTime(RESPONSES_NOW);
      await mockResponses(p, { applications: THREE_WEEKS_APPLICATIONS });
      await p.route('**/api/v1/candidate/applications/rejection-review', (route) =>
        route.fulfill({ json: { data: REVIEW_LOW_DATA } }),
      );
      await p.goto('/app/responses/review', { waitUntil: 'domcontentloaded' });
      await settle(p, '[data-b640-section]');
    },
  },
  { id: 'apply#hh', root: 'main', open: (p) => openApply(p, false) },
  { id: 'apply#sajt', root: 'main', open: (p) => openApply(p, true) },
  {
    id: 'interview#podgotovka',
    root: 'main',
    open: async (p) => {
      await p.clock.setFixedTime(new Date(PREP_NOW));
      await mockPrep(p, { mockup: 'north' });
      await p.goto('/app/responses/next/interview', { waitUntil: 'domcontentloaded' });
      await settle(p, '[data-b640-node="i01"]');
    },
  },
  {
    id: 'offers#sravnenie',
    root: 'main',
    open: (p) => offers(p, '/app/responses/offers', 'o06', { mockup: 'one' }),
  },
  {
    id: 'offers#dva',
    root: 'main',
    open: (p) => offers(p, '/app/responses/offers', 'o06', { mockup: 'two' }),
  },
  {
    id: 'offers#usloviya',
    root: 'main',
    open: (p) => offers(p, '/app/responses/offers/o-med', 'o06a', { mockup: 'one' }),
  },
  {
    id: 'offers#net',
    root: 'main',
    open: (p) => offers(p, '/app/responses/offers', 'o06', { empty: true }),
  },
  {
    id: 'consultant#dialog',
    root: '.b640 aside.panel-col',
    open: (p) =>
      consultant(p, { state: 'ok', dialogsUsed: 3, dialogsLimit: 10, upgradePlan: 'pro' }, true),
  },
  {
    id: 'consultant#limit',
    root: '.b640 aside.panel-col',
    open: (p) =>
      consultant(
        p,
        { state: 'full', dialogsUsed: 3, dialogsLimit: 3, upgradePlan: 'basic' },
        false,
      ),
  },
];
