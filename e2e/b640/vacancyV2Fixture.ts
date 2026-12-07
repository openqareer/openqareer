import type { Page, Route } from '@playwright/test';
import { ADVICE_FIT } from '../../src/features/b640/vacancies/card/desktop/testFit';
import { mockSignedInCabinet } from '../fixtures/mockSignedInCabinet';

/** Данные макета v2 `vacancy.html` (g16): Ладога Логистик, проектный офис, 260–300 тыс. ₽. */
export const V2_ID = 'ladoga-v2';
const OBSERVED = '2026-11-27T09:00:00.000Z';

const json = (route: Route, data: unknown) => route.fulfill({ json: { data, meta: {} } });

const CLUSTER = {
  id: V2_ID,
  canonicalTitle: 'Руководитель проектного офиса',
  canonicalCompany: 'Ладога Логистик',
  canonicalLocation: 'Москва',
  isRemote: false,
  workFormat: 'hybrid',
  salary: { from: 260_000, to: 300_000, currency: 'RUR', gross: true },
  descriptionSummary: 'Склады и маршруты доставки.',
  skills: [],
  primaryUrl: 'https://hh.ru/vacancy/700100',
  sources: [
    {
      sourceType: 'json_api',
      sourceId: 'hh',
      sourceName: 'hh.ru',
      sourceUrl: 'https://hh.ru/vacancy/700100',
      observedAt: OBSERVED,
    },
  ],
  firstObservedAt: OBSERVED,
  lastSeenAt: OBSERVED,
  status: 'active',
  vacanciesCount: 1,
};

const EXPLANATION = {
  clusterId: V2_ID,
  roleMatch: 'target',
  matchingPoints: [],
  missingPoints: [],
  matchingCount: 0,
  missingCount: 0,
  summary: '',
  calculatedAt: OBSERVED,
};

const MARKET = {
  low: 220_000,
  high: 310_000,
  currency: 'RUR',
  period: 'month',
  tax: 'unknown',
  inCity: true,
  vacancyCount: 96,
  computedAt: '2026-11-30T03:00:00.000Z',
};

const person = (id: string, circle: number, name: string | null, role: string, why: string) => ({
  id,
  circle,
  name,
  roleTitle: role,
  evidence: why || null,
  nextStep: 'write_known_contact',
  vacancyId: V2_ID,
  platformMember: name === null,
  message: name === null ? null : { kind: 'known_contact', target: { contactId: `c-${id}` } },
});

const PEOPLE = [
  person('p1', 1, 'Денис Лавров', 'Руководитель складов', 'работали вместе в «Норд Строй»'),
  person('p2', 1, 'Ирина Кольцова', 'HR-директор', ''),
  person('p3', 2, null, '', 'Знаком с Денисом Лавровым'),
];

const DETAIL = {
  id: V2_ID,
  description: 'Склады и маршруты доставки.',
  truncated: false,
  skills: [],
  responsibilities: [],
  brief: {
    opening:
      '«Ладога Логистик» строит склады и маршруты доставки для маркетплейсов: 12 складов в Москве и области, 900 сотрудников.',
    duties: ['Вести портфель из 25 проектов по запуску складов и маршрутов'],
    requirements: [
      'Руководство проектным офисом от 5 лет',
      'Опыт в логистике или складском хозяйстве',
    ],
    conditions: ['График 5/2, с 9:00 до 18:00'],
  },
};

export interface V2Options {
  readonly fit?: object;
  readonly detail?: object;
  readonly quotaLeft?: number;
  readonly salary?: object | null;
  readonly remoteScope?: string;
  /** Отклик уже отправлен. */
  readonly applied?: boolean;
  /** Ответ чтения вакансии вместо карточки. */
  readonly card?: {
    readonly status: number;
    readonly code: string;
    readonly details?: Readonly<Record<string, string>>;
  };
}

function application(applied: boolean, letter: boolean) {
  return {
    id: 'app-1',
    clusterId: V2_ID,
    stage: applied ? 'applied' : 'saved',
    starred: false,
    version: 1,
    appliedAt: applied ? '2026-11-28T09:00:00.000Z' : null,
    materials: { coverLetter: letter, resume: letter },
    vacancy: { title: CLUSTER.canonicalTitle, company: CLUSTER.canonicalCompany },
    followUp: null,
    whoseTurn: 'candidate',
    nearestInterview: null,
    createdAt: OBSERVED,
    updatedAt: OBSERVED,
  };
}

async function mockPeople(page: Page): Promise<void> {
  await page.route(/\/api\/v1\/candidate\/b640\/companies\/[^/?]+\/people/u, (route) =>
    json(route, { items: PEOPLE, total: PEOPLE.length, offset: 0, nextOffset: null }),
  );
  await page.route(/\/api\/v1\/candidate\/b640\/companies\/[^/?]+(\?|$)/u, (route) =>
    json(route, {
      company: {
        key: 'k',
        name: CLUSTER.canonicalCompany,
        location: 'Москва',
        industry: 'Склады и доставка для маркетплейсов',
        vacancyCount: 1,
        want: false,
        vacancies: [],
        recruiters: [],
        sources: [],
      },
      roleVacancies: [],
      roleTotal: 0,
      roleNextOffset: null,
      otherVacancies: [],
      otherTotal: 0,
      applications: {},
    }),
  );
  await page.route('**/api/v1/vacancies/*/contacts', (route) =>
    json(route, {
      contacts: [
        {
          id: 'c1',
          vacancyId: V2_ID,
          companyName: CLUSTER.canonicalCompany,
          fullName: 'Ольга Савина',
          roleTitle: 'Рекрутер этой вакансии',
        },
      ],
      job: null,
    }),
  );
}

async function mockApplyData(page: Page, options: V2Options): Promise<void> {
  const title = CLUSTER.canonicalTitle;
  await page.route('**/api/v1/candidate/hh/resumes*', (route) =>
    json(route, { resumes: [], selected: { id: 'r1', title, text: '' }, readAt: OBSERVED }),
  );
  await page.route('**/api/v1/candidate/hh/resumes/review*', (route) =>
    json(route, {
      requirements: [],
      resumes: [{ resumeId: 'r1', title, status: 'fits', matched: [], missing: [] }],
      recommendedId: 'r1',
    }),
  );
  await page.route(/\/api\/v1\/candidate\/applications(\?|$)/u, (route) =>
    route.fulfill({
      json: { data: [application(options.applied ?? false, options.quotaLeft !== 0)] },
    }),
  );
  const remaining = options.quotaLeft ?? 18;
  await page.route('**/api/v1/candidate/b640/application-quota', (route) =>
    json(route, {
      plan: 'basic',
      limit: 30,
      used: 30 - remaining,
      remaining,
      renewsAt: '2027-01-01T00:00:00+03:00',
    }),
  );
  await page.route('**/api/v1/candidate/decision-profile', (route) =>
    json(route, {
      citizenship: [],
      languages: [],
      workFormats: [],
      salaryFloor: 250_000,
      salaryCurrency: 'RUB',
    }),
  );
}

export async function openV2Card(page: Page, options: V2Options = {}): Promise<void> {
  await mockSignedInCabinet(page, { cabinetB640: true });
  const salary = options.salary === undefined ? CLUSTER.salary : (options.salary ?? undefined);
  const cluster = {
    ...CLUSTER,
    salary,
    ...(options.remoteScope
      ? { isRemote: true, workFormat: 'remote', remoteScope: options.remoteScope }
      : {}),
  };
  await page.route(`**/api/v1/candidate/b640/vacancies/${V2_ID}`, (route) =>
    options.card
      ? route.fulfill({
          status: options.card.status,
          json: {
            error: {
              code: options.card.code,
              message: 'x',
              retryable: false,
              details: options.card.details,
            },
          },
        })
      : json(route, { cluster, explanation: EXPLANATION }),
  );
  await page.route(`**/api/v1/candidate/b640/vacancies/${V2_ID}/market`, (route) =>
    json(route, { market: MARKET }),
  );
  await page.route('**/api/v1/candidate/vacancies/*/fit', (route) =>
    route.fulfill({ json: { data: options.fit ?? ADVICE_FIT } }),
  );
  await page.route('**/api/v1/candidate/vacancies/*/detail', (route) =>
    route.fulfill({ json: { data: options.detail ?? DETAIL } }),
  );
  await page.route('**/api/v1/candidate/currency-rates', (route) =>
    json(route, { date: '2026-12-01', rubPerUnit: { EUR: 92, USD: 80 } }),
  );
  await mockPeople(page);
  await mockApplyData(page, options);
  await page.goto(`/app/vacancies/${V2_ID}`, { waitUntil: 'domcontentloaded' });
}

export const V2_DETAIL = DETAIL;
