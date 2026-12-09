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
      startDate: '2003',
      endDate: '2008',
    },
    {
      id: 'edu-2',
      evidenceMemoryId: 'o-r1',
      institution: 'РАНХиГС',
      qualification: 'MBA',
      startDate: '2016',
      endDate: '2018',
    },
  ],
  courses: [
    { id: 'crs-1', name: 'PMP', provider: 'PMI', year: 2019 },
    {
      id: 'crs-2',
      name: '1С:ERP. Управление предприятием',
      provider: '1С-Учебный центр',
      year: 2020,
    },
    { id: 'crs-3', name: 'Бережливое производство', provider: 'Сколково', year: 2021 },
    { id: 'crs-4', name: 'Финансы для нефинансистов', provider: 'Нетология', year: 2022 },
  ],
  projects: [
    { id: 'prj-1', name: 'ЖК «Северный парк»', employer: 'Норд Строй' },
    { id: 'prj-2', name: 'Логистический центр в Подольске', employer: 'Норд Строй' },
    { id: 'prj-3', name: 'Учётная система для трёх филиалов', employer: 'Норд Строй' },
  ],
  recommendations: [
    { id: 'rec-1', recommender: 'Ирина Белова', organization: 'Норд Строй' },
    { id: 'rec-2', recommender: 'Павел Крылов', organization: 'Сфера Ритейл' },
  ],
  achievements: [
    { id: 'ach-1', kind: 'honor', title: 'Лучший проект года', issuer: 'Норд Строй', date: '2022' },
    { id: 'ach-2', kind: 'organization', title: 'Ассоциация управления проектами СОВНЕТ' },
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
    teamSize: 40,
    skills: ['1С:ERP', 'MS Project', 'Power BI'],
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
    teamSize: 9,
    skills: ['1С:Управление торговлей', 'Excel'],
    bulletMemoryIds: ['o-r2', 'o-o4'],
  },
  {
    id: 'exp-3',
    chronologyMemoryId: 'o-r3',
    title: 'Менеджер по закупкам',
    employer: 'Сфера Ритейл',
    startDate: '2008-01',
    endDate: '2011-01',
    current: false,
    bulletMemoryIds: ['o-r3'],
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

const NOW = new Date().toISOString();

/** Что экран Профиля читает отдельными запросами: статус, доход, резюме под вакансии, площадки. */
export const OLEG_VERSIONS = {
  items: [
    {
      id: 'ver-1',
      title: 'Руководитель PMO, Альфа Девелопмент',
      vacancyId: 'vac-1',
      updatedAt: '2026-11-28T10:00:00.000Z',
    },
    {
      id: 'ver-2',
      title: 'Руководитель проектного офиса, Ладога Логистик',
      vacancyId: 'vac-2',
      updatedAt: NOW,
    },
  ],
  nextCursor: 'next',
  totalCount: 12,
  currentMasterRevision: 'mock-master-1',
};

export const OLEG_INCOME = { current: 240000, expected: null };

export const OLEG_CONNECTIONS = [
  {
    platform: 'hh',
    available: true,
    capabilities: ['resume_read'],
    importsCareerHistory: true,
    status: 'imported',
    importedAt: NOW,
  },
  {
    platform: 'linkedin',
    available: true,
    capabilities: ['lite_identity'],
    importsCareerHistory: false,
    status: 'disconnected',
  },
] as const;

export const OLEG_READER = { method: 'rules', model: null, promptRevision: null, readAt: NOW };

export const OLEG_EVIDENCE = MEMORIES.map((item) => ({
  memoryId: item.id,
  statement: item.statement,
  sourceMessageIds: [] as string[],
}));
