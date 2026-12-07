import type { Page } from '@playwright/test';
import { ADVICE_FIT } from '../../src/features/b640/vacancies/card/desktop/testFit';
import { mockSignedInCabinet } from '../fixtures/mockSignedInCabinet';
import { openV2Card, V2_DETAIL } from './vacancyV2Fixture';

/** Состояния макета g16z (`vacancy.html#sostoyaniya`) в порядке подписей. */
export interface V2State {
  readonly name: string;
  readonly open: (page: Page) => Promise<void>;
  /** Блок сборки, который отвечает карточке состояния. */
  readonly card: string;
  readonly texts: readonly string[];
}

const failed = {
  status: 500,
  json: { error: { code: 'internal', message: 'x', retryable: true } },
};

const OWN_ID = 'own-00000000-0000-4000-8000-000000000001';

function emptyFit(reason: string, requirements: readonly object[]): object {
  return {
    state: 'ready',
    requirements,
    result: {
      status: 'unknown',
      dataState: 'unknown',
      coveragePercent: null,
      coverage: { matched: 0, total: requirements.length, unknown: requirements.length },
      reason,
      gates: {},
      assessments: [],
    },
  };
}

/** 3 из 7 — «с оговоркой». */
function caveatFit(): object {
  const result = ADVICE_FIT.result!;
  const gaps = ['d', 'e', 'f'];
  return {
    ...ADVICE_FIT,
    result: {
      ...result,
      coveragePercent: 43,
      coverage: { matched: 3, total: 7, unknown: 4 },
      assessments: result.assessments.map((row) =>
        gaps.includes(row.requirementId) ? { ...row, status: 'unknown', evidence: [] } : row,
      ),
    },
  };
}

async function openOwn(page: Page): Promise<void> {
  await mockSignedInCabinet(page, { cabinetB640: true });
  await page.route(`**/api/v1/candidate/b640/own-vacancies/${OWN_ID}`, (route) =>
    route.fulfill({
      json: {
        data: {
          id: OWN_ID,
          title: 'Руководитель проектного офиса',
          company: 'Порт Восток',
          location: 'Москва',
          workFormat: 'office',
          url: 'https://jobs.example.com/a/1',
          createdAt: '2026-11-28T10:00:00.000Z',
          coverage: { matched: 6, total: 7 },
          comparing: false,
          text: 'Требования: руководство проектным офисом.',
          fit: ADVICE_FIT,
        },
      },
    }),
  );
  await page.goto(`/app/vacancies/${OWN_ID}`, { waitUntil: 'domcontentloaded' });
}

export const V2_STATES: readonly V2State[] = [
  {
    name: 'Отклик уже отправлен',
    open: (page) => openV2Card(page, { applied: true }),
    card: '.vc2-head',
    texts: ['Откликнулись 28.11', 'Открыть отклик'],
  },
  {
    name: 'Профиль пустой',
    open: (page) => openV2Card(page, { fit: emptyFit('no_eligible_facts', []) }),
    card: '.vc2-col > .vc2-notice',
    texts: ['Нет профиля', 'Добавить опыт'],
  },
  {
    name: 'Вакансия закрыта',
    open: (page) =>
      openV2Card(page, {
        card: {
          status: 410,
          code: 'vacancy_gone',
          details: { closedAt: '2026-11-29T08:00:00.000Z' },
        },
      }),
    card: '.vc2-notice',
    texts: [
      'Вакансия закрыта',
      'Работодатель снял её 29.11. Похожие есть в подборке.',
      'Смотреть вакансии',
    ],
  },
  {
    name: 'Совпадение считается',
    open: (page) => openV2Card(page, { fit: { state: 'processing', requirements: [] } }),
    card: '.vc2-busy',
    texts: ['Считаем совпадение', 'Появится через минуту'],
  },
  {
    name: 'Совпадение не посчиталось',
    open: async (page) => {
      await openV2Card(page, { fit: { state: 'failed', requirements: [] } });
    },
    card: '.vc2-col > .vc2-card:has(.vc2-err)',
    texts: ['Не удалось посчитать совпадение.', 'Повторить'],
  },
  {
    name: 'Мало требований',
    open: (page) =>
      openV2Card(page, {
        fit: emptyFit('too_few_requirements', ADVICE_FIT.requirements.slice(0, 2)),
      }),
    card: '.vc2-col > .vc2-notice',
    texts: ['Мало требований для расчёта', 'Сравните текст с опытом сами.'],
  },
  {
    name: 'Текст вакансии скрыт',
    open: (page) =>
      openV2Card(page, {
        detail: { ...V2_DETAIL, description: '', brief: undefined, textHidden: true },
      }),
    card: '.vc2-col > .vc2-notice',
    texts: ['Текст вакансии скрыт', 'Открыть вакансию на hh.ru'],
  },
  {
    name: 'Текст вакансии читается',
    open: (page) =>
      openV2Card(page, {
        detail: { ...V2_DETAIL, description: '', brief: undefined, pending: true },
      }),
    card: '.vc2-reading',
    texts: ['Читаем текст вакансии'],
  },
  {
    name: 'Вакансия не загрузилась',
    open: (page) => openV2Card(page, { card: { status: 500, code: 'internal' } }),
    card: '.vc2-col > .vc2-card:has(.vc2-err)',
    texts: ['Не удалось загрузить вакансию.', 'Повторить'],
  },
  {
    name: 'Не сохранилась в «Сохранённые»',
    open: async (page) => {
      await openV2Card(page);
      await page.route(/\/api\/v1\/candidate\/applications(\/|$)/u, (route) =>
        route.request().method() === 'GET' ? route.fallback() : route.fulfill(failed),
      );
      await page.locator('.vc2-save').click();
    },
    card: '.vc2-head',
    texts: ['Не удалось сохранить.', 'Повторить'],
  },
  {
    name: 'Деньги в другой валюте',
    open: (page) =>
      openV2Card(page, { salary: { from: 4000, to: 5000, currency: 'EUR', gross: true } }),
    card: '.vc2-money',
    texts: ['4 000–5 000 €', 'по курсу ЦБ'],
  },
  {
    name: 'Удалённо, но не из любой страны',
    open: (page) => openV2Card(page, { remoteScope: 'EU' }),
    card: '.vc2-head',
    texts: ['Сначала проверьте страну'],
  },
  {
    name: 'Отклики на месяц закончились',
    open: (page) => openV2Card(page, { quotaLeft: 0 }),
    card: '.vc2-head',
    texts: ['Новые появятся 1 января', 'Тарифы'],
  },
  {
    name: 'Вакансия, которую вы вставили сами',
    open: openOwn,
    card: '.vc2-notice',
    texts: ['Сравнение с одной вакансией', 'Открыть на сайте', 'Текст вакансии'],
  },
  {
    name: 'Совет ИИ-консультанта: с оговоркой',
    open: (page) => openV2Card(page, { fit: caveatFit() }),
    card: '.vc2-verdict',
    texts: ['ИИ-консультант', 'Можно, с оговоркой'],
  },
];
