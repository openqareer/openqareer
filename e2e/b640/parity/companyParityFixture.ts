// Фикстура карточки компании для сверки: данные те же, что в companies.spec.ts (там они не экспортируются).
import type { Page } from '@playwright/test';
import { mockSignedInCabinet } from '../../fixtures/mockSignedInCabinet';

export const COMPANY_KEY = 'a1b2c3d4e5f6a1b2c3d4e5f6';

const company = {
  key: COMPANY_KEY,
  name: 'Ладога Банк',
  location: 'Москва',
  industry: 'Банки',
  vacancyCount: 1,
  contactsCount: 2,
  contactsImportedAt: '2026-11-10T09:00:00.000Z',
  want: false,
  nextStep: null,
  hasRecruiter: true,
  recruiterSearchStatus: 'idle',
  sources: [{ name: 'hh.ru', observedAt: '2026-11-10T09:00:00.000Z' }],
  vacancies: [],
  recruiters: [],
  relocation: null,
};

const vacancy = (id: string, title: string, from: number, to: number, percent?: number) => ({
  cluster: {
    id,
    canonicalTitle: title,
    canonicalCompany: 'Ладога Банк',
    canonicalLocation: 'Москва',
    isRemote: false,
    workFormat: 'hybrid',
    salary: { from, to, currency: 'RUR' },
    skills: [],
    descriptionSummary: '',
    primaryUrl: '',
    sources: [],
    firstObservedAt: '2026-11-11T09:00:00.000Z',
    lastSeenAt: '2026-11-11T09:00:00.000Z',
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
    ...(percent
      ? {
          fitView: {
            state: 'ready',
            result: {
              status: 'assessed',
              dataState: 'known',
              coveragePercent: percent,
              coverage: { total: 5 },
            },
          },
        }
      : {}),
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
    name: 'Роман Ефимов',
    roleTitle: 'руководитель группы платежей',
    evidence: 'общее место работы в вашем резюме: «Сфера Платежи», 2018–2021',
    nextStep: 'write_known_contact',
    message: { kind: 'known_contact', target: { contactId: 'c-roman' } },
  }),
  person('p2', 2, {
    name: 'Наталья Седова',
    roleTitle: 'директор по разработке',
    evidence: 'Знакома с вашим контактом Роман Ефимов · импорт контактов LinkedIn, 10.11',
    nextStep: 'ask_for_introduction',
  }),
  person('p4', 3, {
    name: 'Алина Громова',
    roleTitle: 'технический рекрутер',
    evidence: 'рекрутер вакансии на hh.ru, 11.11',
    nextStep: 'cold_application',
  }),
];

/** Вход в кабинет и заглушки API карточки компании (карточка + люди компании). */
export async function mockCompanyCard(page: Page): Promise<void> {
  await mockSignedInCabinet(page, { cabinetB640: true });
  await page.route(`**/api/v1/candidate/b640/companies/${COMPANY_KEY}/people?*`, (route) =>
    route.fulfill({ json: { data: { items: PEOPLE, total: 3, offset: 0, nextOffset: null } } }),
  );
  await page.route(`**/api/v1/candidate/b640/companies/${COMPANY_KEY}?*`, (route) =>
    route.fulfill({
      json: {
        data: {
          company,
          site: null,
          roleVacancies: [vacancy('cluster-0', 'Руководитель разработки', 480000, 580000, 86)],
          roleTotal: 1,
          roleNextOffset: null,
          otherVacancies: [vacancy('cluster-9', 'Аналитик данных', 220000, 280000)],
          otherTotal: 1,
          applications: {},
        },
      },
    }),
  );
  await page.route('**/api/v1/candidate/companies/*/want', (route) =>
    route.fulfill({ json: { data: { ok: true } } }),
  );
}
