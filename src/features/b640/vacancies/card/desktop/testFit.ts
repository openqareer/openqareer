import type { VacancyFitView } from '../../../../../../shared/vacancyFit';

const requirement = (id: string, text: string) => ({
  id,
  text,
  sourceQuote: text,
  origin: 'explicit',
  importance: 'high',
  kind: 'experience',
  hard: false,
  stopFactor: false,
  skill: true,
});

const COUNTED = [
  ['a', 'Руководство проектным офисом от 5 лет', '8 лет в «Норд Строй», команда 40 человек'],
  ['b', 'Портфель от 10 проектов', '14 проектов строительства в «Норд Строй»'],
  ['c', 'Бюджетирование и контроль сроков', 'бюджет портфеля 1,2 млрд ₽'],
  ['d', 'Внедрение проектной методологии', 'запуск учётной системы в трёх филиалах'],
  ['e', '1С:ERP или аналог', '1С:ERP в «Норд Строй»'],
  ['f', 'Высшее образование', 'МГСУ, MBA РАНХиГС'],
] as const;

/** Разбор из макета g16: 6 из 7, пробел «Опыт в логистике», два пожелания. */
export const ADVICE_FIT = {
  state: 'ready',
  requirements: [
    ...COUNTED.map(([id, text]) => requirement(id, text)),
    requirement('g', 'Опыт в логистике или складском хозяйстве'),
    requirement('w1', 'Английский на уровне B2'),
    requirement('w2', 'Складские системы WMS'),
  ],
  result: {
    status: 'assessed',
    dataState: 'confirmed',
    coveragePercent: 86,
    coverage: { matched: 6, total: 7, unknown: 1 },
    reason: 'assessed',
    gates: {},
    duties: ['w1', 'w2'],
    wishes: ['w1', 'w2'],
    assessments: [
      ...COUNTED.map(([id]) => ({
        requirementId: id,
        status: 'matched',
        evidence: [{ factId: id, quote: id }],
      })),
      { requirementId: 'g', status: 'unknown', evidence: [] },
      { requirementId: 'w1', status: 'partial', evidence: [{ factId: 'w', quote: 'B1' }] },
      { requirementId: 'w2', status: 'unknown', evidence: [] },
    ],
  },
  cited: { ...Object.fromEntries(COUNTED.map(([id, , fact]) => [id, fact])), w1: 'у вас B1' },
} as unknown as VacancyFitView;
