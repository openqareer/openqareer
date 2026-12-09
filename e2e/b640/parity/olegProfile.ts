// Профиль «Олег Смирнов» из макета profile.html (v2): данные для сверки, не продуктовые.
// Код Профиля не затрагивается: фикстура только подставляет резюме в общий снимок.
import type { MockCareerDiaryFixture } from '../../fixtures/mockSignedInCabinet';

const AT = '2026-09-18T10:00:00.000Z';

function memory(id: string, domain: string, statement: string): Record<string, unknown> {
  return {
    id,
    kind: 'fact',
    domain,
    statement,
    confidence: 'candidate-confirmed',
    sourceMessageIds: [],
    sensitive: false,
    status: 'confirmed',
    createdAt: AT,
    updatedAt: AT,
  };
}

const MEMORIES = [
  memory('o-r1', 'responsibility', 'Руководитель проектного офиса «Норд Строй»'),
  memory('o-r2', 'responsibility', 'Закупки и логистика для 40 магазинов'),
  memory('o-r3', 'responsibility', 'Поставщики стройматериалов для сети'),
  memory('o-o1', 'outcome', 'Запустили учётную систему в трёх филиалах'),
  memory('o-o2', 'outcome', 'Портфель из 14 проектов строительства, бюджет 1,2 млрд ₽'),
  memory('o-o3', 'outcome', 'Команда 40 человек'),
  memory('o-o4', 'outcome', 'Команда 9 человек'),
  memory('o-s1', 'skill', 'Управление проектами'),
  memory('o-s2', 'skill', '1С:ERP'),
  memory('o-s3', 'skill', 'Бюджетирование'),
  memory('o-s4', 'skill', 'Закупки'),
  memory('o-s5', 'skill', 'Логистика'),
  memory('o-s6', 'skill', 'Переговоры'),
];

const SKILLS = [
  'Управление проектами',
  '1С:ERP',
  'Бюджетирование',
  'Закупки',
  'Логистика',
  'Переговоры',
];

const DRAFT = {
  candidate: {
    fullName: 'Олег Смирнов',
    about:
      'Руковожу проектным офисом в строительстве: портфель, бюджеты, сроки, учётные системы. Хочу вести операционную функцию целиком.',
    contact: { fullName: null, email: null, phone: null, location: 'Москва', links: [] },
  },
  targetRole: 'Руководитель проектного офиса',
  skills: SKILLS.map((name, i) => ({ id: `sk-${i + 1}`, evidenceMemoryId: `o-s${i + 1}`, name })),
  education: [
    {
      id: 'edu-1',
      evidenceMemoryId: 'o-r1',
      institution: 'МГСУ',
      qualification: 'Инженер',
      endDate: '2008',
    },
    {
      id: 'edu-2',
      evidenceMemoryId: 'o-r1',
      institution: 'РАНХиГС',
      qualification: 'MBA',
      endDate: '2018',
    },
  ],
  languages: [
    { id: 'lang-1', evidenceMemoryId: 'o-r1', name: 'Русский', cefr: 'C2' },
    { id: 'lang-2', evidenceMemoryId: 'o-r1', name: 'Английский', cefr: 'B1' },
  ],
};

const EXPERIENCE = [
  {
    id: 'exp-1',
    chronologyMemoryId: 'o-r1',
    title: 'Руководитель проектного офиса',
    employer: 'Норд Строй',
    startDate: '2018-01',
    current: true,
    bulletMemoryIds: ['o-o1', 'o-o2', 'o-o3'],
  },
  {
    id: 'exp-2',
    chronologyMemoryId: 'o-r2',
    title: 'Руководитель отдела закупок',
    employer: 'Сфера Ритейл',
    startDate: '2011-01',
    endDate: '2018-01',
    current: false,
    bulletMemoryIds: ['o-o4'],
  },
  {
    id: 'exp-3',
    chronologyMemoryId: 'o-r3',
    title: 'Менеджер по закупкам',
    employer: 'Сфера Ритейл',
    startDate: '2008-01',
    endDate: '2011-01',
    current: false,
    bulletMemoryIds: [],
  },
];

/** Снимок профиля Олега для состояния «обычный» (карьерный дневник нужен как носитель опций). */
export const OLEG_PROFILE: MockCareerDiaryFixture = {
  overview: {},
  goals: [],
  workplace: null,
  profileDraft: DRAFT,
  profileExperiences: EXPERIENCE,
  profileMemories: MEMORIES,
};

export const OLEG_ROLES = ['Руководитель проектного офиса', 'Операционный директор'];
