import type { CareerOptions } from './careerFixture';

/** Ответы «Карьеры» для состояний «смена профессии» и «рост»: общие для специй и сверки с макетами. */
export const PROFESSION_PATH = {
  state: 'ready',
  target: 'Продакт-менеджер',
  forms: { toBecome: 'продакт-менеджеры', genitive: 'продакта', instrumental: 'продактом' },
  sampleSize: 118,
  observedAt: '2026-11-10T09:00:00.000Z',
  requirements: [
    { name: 'Управление командой', vacancies: 60, inProfile: true },
    { name: 'Бюджет', vacancies: 44, inProfile: true },
    { name: 'Исследования', vacancies: 70, inProfile: false },
    { name: 'Метрики', vacancies: 66, inProfile: false },
  ],
  wage: {
    state: 'ready',
    min: 350_000,
    max: 420_000,
    sampleSize: 24,
    observedAt: '2026-11-10T09:00:00.000Z',
  },
  responses: { sent: 3, invited: 0 },
  lowerIncome: null,
};

export const PLACE = { company: 'Вектор Банк', title: 'Руководитель разработки' };
export const GROWTH_NO_GOAL = { state: 'no_goal', ...PLACE };
export const GROWTH_READY = {
  state: 'ready',
  ...PLACE,
  goal: { kind: 'promotion', chosenAt: '2026-01-12T09:00:00.000Z' },
  steps: [
    { title: 'План 90 дней закрыт', sub: '1 марта', state: 'done', source: 'из плана 30-60-90' },
    {
      title: 'Вторая команда — платформа',
      sub: 'до 31 декабря',
      state: 'now',
      source: 'цель в дневнике от 3 марта',
    },
    {
      title: 'Бюджет направления',
      sub: 'срок прошёл 30 июня',
      state: 'next',
      source: 'цель в дневнике от 10 января',
    },
  ],
  arguments: [
    {
      id: 'e1',
      text: 'Выпуск релиза: с 14 до 5 дней',
      date: '2026-01-03',
      weekStart: '2025-12-29',
      source: 'Дневник, 3 января',
    },
    {
      id: 'e2',
      text: 'Наняли 2 разработчиков в срок',
      date: '2026-02-20',
      weekStart: '2026-02-16',
      source: 'Дневник, 20 февраля',
    },
  ],
  wage: {
    state: 'ready',
    min: 600_000,
    max: 750_000,
    sampleSize: 31,
    observedAt: '2026-11-10T09:00:00.000Z',
  },
};

export const CHANGING: CareerOptions = {
  status: 'changing_profession',
  professionPath: PROFESSION_PATH,
  income: 440_000,
};

export const WORKING: CareerOptions = { status: 'working', growth: GROWTH_READY };
