import { expect, type Page } from '@playwright/test';
import { mockSignedInCabinet } from '../fixtures/mockSignedInCabinet';

/** Фикстуры «Сегодня» нового кабинета: общие для 390 и 1440. */
const API = '**/api/v1/candidate';

export type StatusId =
  'looking' | 'job_search' | 'choosing_role' | 'changing_profession' | 'working';

export const TITLES: Record<StatusId, string> = {
  looking: 'Присматриваюсь',
  job_search: 'Ищу работу',
  choosing_role: 'Ищу, кем работать',
  changing_profession: 'Меняю профессию: продакт-менеджер',
  working: 'Работаю',
};

const MODULES: Record<StatusId, readonly (readonly [string, string])[]> = {
  looking: [
    ['weekly_vacancies', 'Вакансии за неделю'],
    ['applications_summary', 'Ваши отклики'],
  ],
  job_search: [
    ['next_action', 'Следующее действие'],
    ['applications_summary', 'Ваши отклики'],
    ['profile_question', 'Один вопрос о профиле'],
  ],
  choosing_role: [
    ['role_options', 'Какая роль вам ближе'],
    ['role_vacancies', 'Вакансии по этой роли'],
  ],
  changing_profession: [
    ['profession_fit', 'Требования новой профессии'],
    ['profession_reason', 'Почему вы меняете профессию?'],
    ['profile_question', 'Один вопрос о профиле'],
    ['applications_summary', 'Ваши отклики'],
  ],
  working: [
    ['onboarding_plan', 'План на первые 90 дней'],
    ['next_meeting', 'Ближайшая встреча'],
    ['record_result', 'В профиль: результат'],
  ],
};

export const REVERT = {
  changeId: 'ch-1',
  previousStatus: 'job_search',
  previousTitle: 'Ищу работу',
  until: '2099-01-01T00:00:00.000Z',
};

function statusToday(status: StatusId, revert: typeof REVERT | null = null) {
  return {
    status,
    title: TITLES[status],
    chosen: true,
    since: '2026-10-02T09:00:00.000Z',
    modules: MODULES[status].map(([key, title]) => ({ key, title })),
    revert,
  };
}

const SKILL_DEMAND = {
  state: 'ready',
  roles: [
    {
      roleTitle: 'Продакт-менеджер',
      sampleSize: 118,
      observedAt: '2026-11-10T09:00:00.000Z',
      skills: [
        { name: 'Планирование релизов', vacancies: 40, inProfile: true },
        { name: 'Работа с заказчиком', vacancies: 36, inProfile: true },
        { name: 'Исследования пользователей', vacancies: 31, inProfile: false },
        { name: 'A/B-тесты', vacancies: 22, inProfile: false },
      ],
    },
  ],
};

export interface Note {
  id: string;
  kind: string;
  title: string;
  createdAt: string;
  readAt: string | null;
  action: { label: string; href: string };
}

export function note(index: number, overrides: Partial<Note> = {}): Note {
  const id = `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
  return {
    id,
    kind: 'employer_reply',
    title: 'Есть ответ работодателя',
    createdAt: new Date(Date.now() - index * 60_000).toISOString(),
    readAt: null,
    action: {
      label: 'Напомнить рекрутеру',
      href: `/app?view=responses&notificationSource=app-${index}`,
    },
    ...overrides,
  };
}

export const OLD = '2026-11-02T09:00:00.000Z';

export function firstPage(): Note[] {
  return [
    note(1),
    note(2, { kind: 'email_approval', title: 'Письмо ждёт одобрения' }),
    note(3, {
      kind: 'footprint_findings',
      title: 'Есть находки для проверки',
      createdAt: OLD,
      readAt: OLD,
    }),
    note(4, {
      kind: 'new_vacancies_by_role',
      title: 'Новые вакансии по вашей роли',
      createdAt: OLD,
      readAt: OLD,
    }),
  ];
}

/** Ответ `/candidate/today` в форме прода 16.11: пустые `dueAt` и `fit`, у поста — `draftId`. */
export const PROD_DAY = {
  digest: {
    waitingForYou: 3,
    newVacancies: 0,
    followUpsDueToday: 0,
    followUpsOverdue: 1,
    closedVacancies: 0,
    interviewsAhead: 0,
    nextInterview: null,
    newVacanciesCaption: null,
    followUpCaptions: [],
  },
  queue: [
    {
      kind: 'follow_up',
      applicationId: 'app-prod-1',
      title: 'Director of Engineering, AI Functions',
      company: 'Snowflake',
      eyebrow: 'ответа нет 47 дней',
      dueAt: '2026-10-05T00:00:00.000Z',
      fit: null,
    },
    ...['о найме инженеров', 'про рост команды'].map((title, index) => ({
      kind: 'linkedin_post',
      draftId: `draft-${index + 1}`,
      title,
      company: 'LinkedIn',
      eyebrow: 'сам не опубликуется',
      dueAt: null,
      fit: null,
    })),
  ],
  followUps: [],
  sinceLastVisit: { since: null, items: [] },
  vacanciesPending: false,
  momentum: null,
  funnel: { favorites: 2, applied: 13, responses: 2, interviews: 1, offers: 1 },
  queueTotal: 3,
  queueRevision: 'rev-1',
  queueOffset: 0,
  connectedSources: ['linkedin'],
};

export const SIGNALS = {
  started_search: {
    kind: 'started_search',
    question: { before: 'Похоже, вы ', accent: 'начали искать работу', after: '. Верно?' },
    facts: ['3 отклика за неделю, раньше 0', 'Отправили сами, не автооткликами'],
    suggest: { status: 'job_search', targetProfession: null },
  },
  changing_profession: {
    kind: 'changing_profession',
    question: {
      before: 'Смотрите вакансии по направлению ',
      accent: 'Управление продуктом',
      after: '. Хотите сменить профессию?',
    },
    facts: ['За 3 недели сохранили 4 вакансии этого направления', 'Откликнулись на 2 из них'],
    suggest: { status: 'changing_profession', targetProfession: 'Управление продуктом' },
  },
} as const;

export interface Mocks {
  /** Сигнал, который показывает «Сегодня»; без него вопроса нет. */
  readonly signal?: keyof typeof SIGNALS;
  /** День в форме прода вместо общей фикстуры. */
  readonly prodDay?: boolean;
  /** День без дел: очередь пуста, напоминаний нет. */
  readonly emptyDay?: boolean;
  /** Сколько первых чтений дня оборвать, как при истёкшем ожидании. */
  readonly dayFailures?: number;
  readonly status?: StatusId;
  readonly revert?: boolean;
  /** Сколько первых чтений статуса отдать ошибкой. */
  readonly statusFailures?: number;
  readonly notes?: Note[];
  readonly hasMore?: boolean;
  /** B650 s05b: отклики кандидата; без них список пуст и событий нет. */
  readonly responses?: readonly Record<string, unknown>[];
  /** Свои маршруты поверх общих: регистрируются перед открытием страницы. */
  readonly routes?: (page: Page) => Promise<void>;
  /** Дополнение к общему мокам кабинета: резюме, число вакансий (сверка с макетами). */
  readonly cabinet?: Partial<Parameters<typeof mockSignedInCabinet>[1]>;
}

/** Отклик, который не дошёл: нужен вход в hh.ru (макет s05b). */
export const UNDELIVERED = {
  id: 'r-karta',
  candidateId: 'c',
  clusterId: 'cl-karta',
  stage: 'applied',
  closedReason: null,
  archiveReason: null,
  archivePreviousStage: null,
  processProfile: 'standard',
  vacancy: { title: 'Руководитель платформы', company: 'Карта Технологии', url: '', source: 'hh' },
  notes: null,
  followUpDueAt: null,
  stageChangedAt: '2026-11-20T10:00:00.000Z',
  version: 1,
  createdAt: '2026-11-20T10:00:00.000Z',
  updatedAt: '2026-11-20T10:00:00.000Z',
  appliedAt: '2026-11-20T10:00:00.000Z',
  followUp: null,
  whoseTurn: 'candidate',
  materials: { coverLetter: true, resume: true },
  nearestInterview: null,
  deliveryReceipt: { kind: 'failure_note', value: 'Не доставлено: нужен вход в hh.ru' },
  deliveryReceiptRecordedAt: '2026-11-21T10:00:00.000Z',
};

export interface Calls {
  readonly answers: string[];
  readonly read: string[];
  readAll: number;
  reverted: number;
}

export async function openCabinet(page: Page, path: string, mocks: Mocks = {}): Promise<Calls> {
  const calls: Calls = { answers: [], read: [], readAll: 0, reverted: 0 };
  let status = mocks.status ?? 'job_search';
  let revert = mocks.revert ? REVERT : null;
  let failures = mocks.statusFailures ?? 0;
  let notes = mocks.notes ?? firstPage();
  await mockSignedInCabinet(page, { cabinetB640: true, ...mocks.cabinet });
  const responses = mocks.responses ?? [];
  await page.route(`${API}/applications?**`, (route) =>
    route.fulfill({
      json: { data: responses, meta: { total: responses.length, offset: 0, limit: 100 } },
    }),
  );
  await page.route(`${API}/status/today`, (route) => {
    if (failures > 0) {
      failures -= 1;
      return route.fulfill({
        status: 500,
        json: { error: { code: 'internal', message: 'Сбой.' } },
      });
    }
    return route.fulfill({ json: { data: { today: statusToday(status, revert) } } });
  });
  let dayFailures = mocks.dayFailures ?? 0;
  await page.route(`${API}/today?**`, (route) => {
    if (dayFailures > 0) {
      dayFailures -= 1;
      return route.abort('timedout');
    }
    if (mocks.emptyDay) {
      return route.fulfill({
        json: {
          data: {
            ...PROD_DAY,
            queue: [],
            queueTotal: 0,
            digest: { ...PROD_DAY.digest, waitingForYou: 0, followUpsOverdue: 0 },
          },
        },
      });
    }
    return mocks.prodDay ? route.fulfill({ json: { data: PROD_DAY } }) : route.fallback();
  });
  await page.route(`${API}/status/revert`, (route) => {
    calls.reverted += 1;
    status = 'job_search';
    revert = null;
    return route.fulfill({
      json: {
        data: {
          current: {
            status,
            label: TITLES[status],
            title: TITLES[status],
            targetProfession: null,
            since: null,
            chosen: true,
          },
          statuses: [],
          history: [],
          revert: null,
        },
      },
    });
  });
  let signal: (typeof SIGNALS)[keyof typeof SIGNALS] | null = mocks.signal
    ? SIGNALS[mocks.signal]
    : null;
  let answered: { id: string; kind: string; answer: string; undoUntil: string } | null = null;
  await page.route(`${API}/status/signal**`, (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/answer/undo')) {
      calls.answers.push('undo');
      signal = mocks.signal ? SIGNALS[mocks.signal] : null;
      answered = null;
    } else if (url.pathname.endsWith('/answer')) {
      const body = route.request().postDataJSON() as { kind: string; answer: string };
      calls.answers.push(body.answer);
      answered = { id: 'ans-1', ...body, undoUntil: '2099-01-01T00:00:00.000Z' };
      signal = null;
    }
    return route.fulfill({ json: { data: { signal, answered } } });
  });
  await page.route(`${API}/role-skill-demand`, (route) =>
    route.fulfill({ json: { data: SKILL_DEMAND } }),
  );
  await page.route(`${API}/notifications**`, (route) => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    const unreadCount = notes.filter((item) => item.readAt === null).length;
    if (url.pathname.endsWith('/notifications') && method === 'GET') {
      if (url.searchParams.get('cursor')) {
        const more = Array.from({ length: 20 }, (_, index) =>
          note(100 + index, { title: `Раннее событие ${index + 1}`, createdAt: OLD, readAt: OLD }),
        );
        return route.fulfill({ json: { data: { items: more, unreadCount, nextCursor: null } } });
      }
      const nextCursor = mocks.hasMore ? 'c2' : null;
      return route.fulfill({ json: { data: { items: notes, unreadCount, nextCursor } } });
    }
    if (url.pathname.endsWith('/read-all') && method === 'PUT') {
      calls.readAll += 1;
      notes = notes.map((item) => ({ ...item, readAt: item.readAt ?? OLD }));
      return route.fulfill({ json: { data: { updated: unreadCount } } });
    }
    const match = url.pathname.match(/notifications\/([0-9a-f-]{36})\/read$/u);
    if (match && method === 'PUT') {
      calls.read.push(match[1]);
      notes = notes.map((item) => (item.id === match[1] ? { ...item, readAt: OLD } : item));
      return route.fulfill({ json: { data: { id: match[1], readAt: OLD } } });
    }
    return route.fallback();
  });
  // B671: лента нового кабинета — те же события в форме нового маршрута.
  await page.route(`${API}/b640/notifications**`, (route) => {
    const url = new URL(route.request().url());
    const unreadCount = notes.filter((item) => item.readAt === null).length;
    const later = Boolean(url.searchParams.get('cursor'));
    const source = later
      ? Array.from({ length: 20 }, (_, index) =>
          note(100 + index, { title: `Раннее событие ${index + 1}`, createdAt: OLD, readAt: OLD }),
        )
      : notes;
    const items = source.map((item) => ({
      id: item.id,
      kind: item.kind,
      category: 'responses',
      important: false,
      title: item.title,
      company: null,
      role: null,
      eventAt: null,
      createdAt: item.createdAt,
      readAt: item.readAt,
      sourceType: 'application',
      sourceId: new URL(item.action.href, 'https://x.invalid').searchParams.get(
        'notificationSource',
      ),
    }));
    const nextCursor = !later && mocks.hasMore ? '20' : null;
    return route.fulfill({ json: { data: { items, pinned: [], unreadCount, nextCursor } } });
  });
  await mocks.routes?.(page);
  await page.goto(path, { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('cabinet-b640')).toBeVisible({ timeout: 15_000 });
  return calls;
}
