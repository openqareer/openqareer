// Данные «Дневника» из макетов B813 v2 (diary, diary-goals): неделя «8–14 фев», оборот контейнера, найм.
// Нужны сверке с макетом: «сегодня» = воскресенье 14 февраля 2027, платформа начата 18 января.

export const DIARY_MOCKUP_NOW = '2027-02-14T12:00:00+03:00';
const DAY = '2027-02-14';

function entry(
  id: string,
  date: string,
  weekStart: string,
  kind: string,
  text: string,
  goalId: string | null,
) {
  return {
    id,
    date,
    weekStart,
    kind,
    text,
    goalId,
    createdAt: `${date}T10:00:00.000Z`,
    updatedAt: `${date}T10:00:00.000Z`,
  };
}

export const MOCKUP_ENTRIES = [
  entry(
    'e1',
    '2027-02-14',
    '2027-02-08',
    'result',
    'Оборот контейнера снизился до 34 часов: убрали ручную сверку документов на въезде.',
    'g-turn',
  ),
  entry(
    'e2',
    '2027-02-11',
    '2027-02-08',
    'problem',
    'Кран на втором причале стоял двое суток: ждали запчасти от поставщика.',
    null,
  ),
  entry(
    'e3',
    '2027-02-10',
    '2027-02-08',
    'meeting',
    'Финальное интервью кандидата на первую вакансию перенесли на 18 февраля.',
    'g-hire',
  ),
  entry(
    'e4',
    '2027-02-05',
    '2027-02-01',
    'result',
    'Оборот контейнера 36 часов: впервые ниже 38.',
    'g-turn',
  ),
  entry(
    'e5',
    '2027-02-02',
    '2027-02-01',
    'note',
    'Директор отменила переход на общую систему учёта: компания меняет её в 2027 году.',
    null,
  ),
  entry(
    'e6',
    '2027-01-28',
    '2027-01-25',
    'result',
    'Оборот контейнера 38 часов: убрали ручную сверку документов на въезде.',
    'g-turn',
  ),
];

function measurement(goalId: string, value: number, date: string) {
  return {
    id: `m-${goalId}-${date}`,
    goalId,
    value,
    measuredAt: date,
    note: null,
    source: 'candidate_entered',
    createdAt: '',
  };
}

function indicator(
  id: string,
  title: string,
  unit: string,
  baseline: number | null,
  target: number | null,
  latest: number | null,
  date = DAY,
) {
  return {
    id,
    title,
    type: 'operational',
    horizon: 'quarter',
    startDate: '2027-01-12',
    dueDate: '2027-03-31',
    unit,
    baselineValue: baseline,
    targetValue: target,
    valueSource: 'candidate_entered',
    parentGoalId: null,
    isPrimary: false,
    createdAt: '',
    updatedAt: '',
    latestMeasurement: latest === null ? null : measurement(id, latest, date),
    risk: { status: 'on_track', rule: 'linear_progress_v1', explanation: '' },
  };
}

function card(
  id: string,
  title: string,
  dueDate: string,
  status: 'on_track' | 'at_risk',
  setBy: string,
  shortTitle: string,
  indicators: ReturnType<typeof indicator>[],
) {
  return {
    ...indicator(id, title, '', null, null, null),
    dueDate,
    risk: { status, rule: 'linear_progress_v1', explanation: '' },
    details: {
      setBy,
      agreedOn: null,
      weight: null,
      archive: null,
      quarterTargets: null,
      transfer: null,
      shortTitle,
    },
    indicators,
  };
}

export const MOCKUP_CARDS = [
  card(
    'g-turn',
    'Сократить оборот контейнера до 30 часов',
    '2027-02-27',
    'on_track',
    'manager',
    'оборот контейнера',
    [
      indicator('i-turn', 'Оборот контейнера, часов', 'часов', 42, 30, 34),
      indicator('i-norm', 'Недель подряд в норме', 'недель', 0, 4, 2),
      indicator('i-safe', 'Закрытые замечания охраны труда', '', null, null, null),
    ],
  ),
  card('g-hire', 'Закрыть 2 вакансии в команду', '2027-03-31', 'at_risk', 'manager', 'найм', [
    indicator('i-hire', 'Закрыто вакансий', 'вакансий', 0, 2, 0),
    indicator('i-time', 'Срок найма: до оффера и до выхода', '', null, null, null),
  ]),
  card(
    'g-idle',
    'Простои техники: с 6 до 2 в месяц',
    '2027-03-31',
    'on_track',
    'manager',
    'простои техники',
    [
      indicator('i-idle', 'Простоев техники в месяц', 'в месяц', 6, 2, 6, '2027-01-24'),
      indicator('i-fast', 'Доля срочных простоев и время восстановления', '', null, null, null),
    ],
  ),
  card(
    'g-load',
    'Погрузки по графику: 95 % за год',
    '2027-12-31',
    'on_track',
    'manager',
    'погрузки по графику',
    [indicator('i-load', 'Доля погрузок по графику', '%', 70, 95, 82)],
  ),
];

export const MOCKUP_WEEK = {
  weekStart: '2027-02-08',
  entries: MOCKUP_ENTRIES.filter((item) => item.weekStart === '2027-02-08'),
  achievedEntryIds: ['e1', 'e3'],
  blockers: '',
  plan: [
    { text: 'Разобрать, где контейнер ждёт на въезде', goalId: 'g-turn', source: 'goal_at_risk' },
    {
      text: 'Финальное интервью кандидата 18 февраля: решение за 2 дня',
      goalId: 'g-hire',
      source: 'carried',
    },
    { text: 'Пересчитать простои техники за январь', goalId: 'g-idle', source: 'carried' },
  ],
  saved: null,
};
