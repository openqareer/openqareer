// Данные «Истории» и «Моих связей» для сверки: набор макетов profile-history.html и profile-links.html.
import type { Page } from '@playwright/test';
import { CANDIDATE_STATUS_OPTIONS } from '../../../shared/candidateStatus';

const API = '**/api/v1/candidate';
const AT = (day: number, hour = 9) => new Date(Date.UTC(2026, 10, day, hour)).toISOString();
/** «Сегодня, 1 декабря» макета. */
export const HISTORY_NOW = '2026-12-01T12:00:00.000Z';

function edit(id: string, overrides: Record<string, unknown>) {
  return {
    id,
    actor: 'candidate',
    section: 'experience',
    kind: 'value',
    itemId: 'exp-1',
    label: 'Город',
    previousText: '',
    appliedText: '',
    createdAt: AT(30),
    revertedAt: null,
    ...overrides,
  };
}

const TODAY = new Date(Date.UTC(2026, 11, 1, 9)).toISOString();
const ENTRIES = [
  {
    id: 'act-1',
    entry: 'action',
    text: 'собрал резюме под вакансию «Руководитель проектного офиса», Ладога Логистик',
    createdAt: TODAY,
    target: { kind: 'application', applicationId: 'r7' },
  },
  edit('e1', { section: 'skills', label: 'Навыки', appliedText: 'Переговоры', createdAt: TODAY }),
  edit('e2', {
    label: '«Норд Строй» · результаты',
    previousText: 'Портфель проектов строительства',
    appliedText: 'Портфель из 14 проектов строительства',
    createdAt: TODAY,
  }),
  edit('e3', {
    previousText: 'Москва',
    appliedText: 'Санкт-Петербург',
    createdAt: TODAY,
    revertedAt: TODAY,
  }),
  edit('e4', {
    section: 'status',
    label: 'Статус поиска',
    previousText: 'Ищу, кем работать',
    appliedText: 'Ищу работу',
    revertable: true,
  }),
  edit('e5', {
    section: 'income',
    label: 'Доход сейчас',
    appliedText: '240 000 ₽ в месяц',
    createdAt: AT(30, 8),
    revertable: true,
  }),
  edit('e6', {
    section: 'languages',
    label: 'Языки · английский',
    previousText: 'A2',
    appliedText: 'B1, средний',
    createdAt: AT(30, 7),
  }),
  edit('e7', {
    label: 'Опыт',
    appliedText: 'Менеджер по закупкам, «Сфера Ритейл»',
    createdAt: AT(28),
  }),
];

export async function mockProfileHistory(page: Page): Promise<void> {
  await page.route(`${API}/profile/history**`, (route) => {
    const url = new URL(route.request().url());
    const pageNumber = Number(url.searchParams.get('page') ?? 0);
    return route.fulfill({
      json: {
        data: {
          entries: pageNumber === 0 ? ENTRIES : [],
          total: 28 + 14,
          page: pageNumber,
          pageSize: 20,
          counts: { edits: 28, actions: 14 },
        },
      },
    });
  });
}

function contact(
  index: number,
  fullName: string,
  companyName: string,
  roleTitle: string,
  extra: Record<string, unknown> = {},
) {
  return {
    id: `contact:c-${index}`,
    fullName,
    companyName,
    roleTitle,
    inSelection: true,
    company: null,
    vacancyId: null,
    circle: 1,
    via: null,
    message: { kind: 'known_contact', target: { contactId: `c-${index}` } },
    ...extra,
  };
}

const LADOGA = { company: { key: 'ladoga-logistics', vacancies: 2 }, vacancyId: 'v-1' };
const CONTACTS = [
  contact(
    1,
    'Денис Лавров',
    'Ладога Логистик',
    'Руководитель складов · работали вместе в «Норд Строй»',
    LADOGA,
  ),
  contact(2, 'Ирина Кольцова', 'Ладога Логистик', 'HR-директор', LADOGA),
  contact(3, 'Олеся Миронова', 'Северный Терминал', 'Руководитель отдела закупок', {
    vacancyId: 'v-2',
    company: { key: 'severny-terminal', vacancies: 1 },
  }),
  contact(
    4,
    'Артём Соколов',
    'Гранд Ритейл',
    'Операционный директор · знакомы через Дениса Лаврова',
    {
      vacancyId: 'v-3',
      company: { key: 'grand-retail', vacancies: 4 },
      circle: 2,
      via: 'Денис Лавров',
      message: { kind: 'ask_introduction', target: { contactId: 'c-1', vacancyId: 'v-3' } },
    },
  ),
];

export async function mockConnections(page: Page): Promise<void> {
  await page.route(`${API}/b640/connections**`, (route) => {
    const offset = Number(new URL(route.request().url()).searchParams.get('offset') ?? 0);
    const items = CONTACTS.slice(offset, offset + 20);
    return route.fulfill({
      json: {
        data: {
          items,
          total: 41,
          connections: 512,
          selectionCompanies: 3,
          selectionPending: false,
          offset,
          nextOffset: null,
          linkedinImport: { state: 'imported', importedAt: AT(10), importedCount: 512 },
        },
      },
    });
  });
  await page.route(`${API}/b640/contact-messages`, (route) =>
    route.fulfill({
      status: 201,
      json: {
        data: {
          id: 'm-1',
          kind: 'known_contact',
          text: 'Денис, привет! Вижу у вас в «Ладога Логистик» вакансию руководителя проектного офиса.',
          recipient: { name: 'Денис Лавров', linkedinUrl: null },
          createdAt: AT(12),
        },
      },
    }),
  );
}

const STATUS_LABELS = new Map(CANDIDATE_STATUS_OPTIONS.map((option) => [option.id, option.label]));

/** Статус «Ищу работу»; выбор «Работаю» показывает «Что изменится» (g08s). */
export async function mockStatus(page: Page): Promise<void> {
  await page.route(`${API}/status`, (route) =>
    route.fulfill({
      json: {
        data: {
          current: {
            status: 'job_search',
            label: 'Ищу работу',
            title: 'Ищу работу',
            targetProfession: null,
            since: null,
            chosen: true,
          },
          statuses: CANDIDATE_STATUS_OPTIONS.map(({ id, label, caption }) => ({
            id,
            label,
            caption,
          })),
          history: [
            { id: 'h2', status: 'job_search', title: 'Ищу работу', since: AT(30) },
            { id: 'h1', status: 'choosing_role', title: 'Ищу, кем работать', since: AT(26) },
          ],
          revert: null,
        },
      },
    }),
  );
  await page.route(`${API}/status/preview`, (route) => {
    const body = route.request().postDataJSON() as { status: string };
    return route.fulfill({
      json: {
        data: {
          preview: {
            from: 'job_search',
            to: body.status,
            title: STATUS_LABELS.get(body.status as never) ?? body.status,
            unchanged: body.status === 'job_search',
            appears: ['План на первые 90 дней', 'Ближайшая встреча', 'Запись результата в профиль'],
            leaves: ['Подборка новых вакансий по ролям', 'Следующий шаг по откликам'],
            stays: ['Резюме и письма', 'Отправленные отклики'],
            options: [
              {
                key: 'pauseAutoApply',
                label: 'Поставить автоотклики на паузу',
                hint: '',
                checked: true,
              },
              {
                key: 'weeklySelection',
                label: 'До выхода: план в «Дневнике»',
                hint: '',
                checked: false,
              },
            ],
          },
        },
      },
    });
  });
}

/** Фото ещё нет: окно показывает только «Загрузить фото» (g08p). */
export async function mockPhoto(page: Page): Promise<void> {
  await page.route(`${API}/profile/photo/resume`, (route) =>
    route.fulfill({ json: { data: { inResume: true } } }),
  );
}
