import type { Page } from '@playwright/test';
import { openCabinet, type Mocks } from './todayFixture';

/** «Сегодня» на 1440: данные состояний макета today.html. */
const API = '**/api/v1/candidate';

const item = (extra: Record<string, unknown>) => ({
  company: null,
  eyebrow: null,
  dueAt: null,
  fit: null,
  ...extra,
});

export const WIDE_QUEUE = [
  item({
    kind: 'candidate_turn',
    material: 'letter_draft',
    applicationId: 'app-north',
    title: 'Операционный директор',
    company: 'Северный Терминал',
  }),
  item({
    kind: 'candidate_turn',
    material: 'cover_letter',
    applicationId: 'app-sfera',
    title: 'Руководитель проектного офиса',
    company: 'Сфера Софт',
  }),
  item({ kind: 'linkedin_post', draftId: 'draft-1', title: 'о запуске учётной системы' }),
];

export function wideDay(queue: readonly unknown[] = WIDE_QUEUE, total = queue.length) {
  return {
    digest: {
      waitingForYou: queue.length,
      newVacancies: 3,
      followUpsDueToday: 0,
      followUpsOverdue: 0,
      closedVacancies: 0,
      interviewsAhead: 0,
      nextInterview: null,
      newVacanciesCaption: null,
      followUpCaptions: [],
    },
    queue,
    followUps: [],
    sinceLastVisit: { since: null, items: [] },
    vacanciesPending: false,
    momentum: null,
    funnel: { favorites: 0, applied: 0, responses: 0, interviews: 0, offers: 0 },
    queueTotal: total,
    queueRevision: 'rev-w',
    queueOffset: 0,
    connectedSources: [],
  };
}

export interface WideMocks extends Mocks {
  /** Роли поиска; пустой список открывает вопрос статуса. */
  readonly searchRoles?: readonly string[];
  readonly day?: ReturnType<typeof wideDay>;
  readonly targetProfession?: string | null;
}

async function wideRoutes(page: Page, mocks: WideMocks): Promise<void> {
  const roles = mocks.searchRoles ?? ['Операционный директор'];
  await page.route(`${API}/career-diary`, (route) =>
    route.fulfill({ json: { data: { primaryWorkplace: null } } }),
  );
  await page.route(`${API}/career-diary/goal-cards`, (route) =>
    route.fulfill({ json: { data: { items: [], archived: [] } } }),
  );
  await page.route(`${API}/campaign`, (route) =>
    route.fulfill({
      json: {
        data: {
          roles: { value: roles, source: 'candidate' },
          regions: { value: [], source: 'candidate' },
          titlesRu: {},
        },
      },
    }),
  );
  await page.route(`${API}/today?**`, (route) =>
    route.fulfill({ json: { data: mocks.day ?? wideDay() } }),
  );
  await page.route(`${API}/status`, (route) =>
    route.fulfill({
      json: {
        data: {
          current: {
            status: mocks.status ?? 'job_search',
            targetProfession: mocks.targetProfession ?? null,
          },
          statuses: [],
          history: [],
          revert: null,
        },
      },
    }),
  );
}

export function openWideToday(page: Page, mocks: WideMocks = {}) {
  return openCabinet(page, '/app/today', {
    ...mocks,
    routes: async (target) => {
      await wideRoutes(target, mocks);
      await mocks.routes?.(target);
    },
  });
}
