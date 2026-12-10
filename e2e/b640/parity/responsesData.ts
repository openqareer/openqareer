import { application } from '../responsesFixture';

const DAY = 86_400_000;
/** «Сейчас» макета responses.html ≈ 22 декабря: день месяца переводим в «сколько дней назад». */
const MOCK_TODAY = 22;
const dec = (day: number): string => new Date(Date.now() - (MOCK_TODAY - day) * DAY).toISOString();
const ahead = (days: number): string => new Date(Date.now() + days * DAY).toISOString();

type Stub = ReturnType<typeof application>;

const HH = { source: 'hh', url: 'https://hh.ru/vacancy/1' } as const;

function vac(title: string, company: string, source = HH): Record<string, unknown> {
  return { title, company, url: source.url, source: source.source };
}

/** g20, первые дни: четыре отклика, первый раскрыт. */
export const SPISOK_APPLICATIONS: Stub[] = [
  application('r-ladoga', 'Руководитель проектного офиса', 'Ладога Логистик', {
    appliedAt: dec(1),
    stageChangedAt: dec(1),
    notes: 'Через Дениса Лаврова узнать, кто руководит складами',
    deliveryReceipt: { kind: 'auto_reply', value: 'ok' },
    deliveryReceiptRecordedAt: dec(1),
  }),
  application('r-sever', 'Операционный директор', 'Северный Терминал', {
    stage: 'saved',
    appliedAt: null,
    whoseTurn: 'candidate',
    updatedAt: dec(1),
    stageChangedAt: dec(1),
    materials: { coverLetter: false, resume: false },
  }),
  application('r-alfa', 'Руководитель PMO', 'Альфа Девелопмент', {
    stage: 'saved',
    appliedAt: null,
    whoseTurn: 'candidate',
    updatedAt: dec(1),
    stageChangedAt: dec(1),
    vacancy: vac('Руководитель PMO', 'Альфа Девелопмент', {
      source: 'company_site',
      url: 'https://alfa.example/jobs/1',
    }),
    materials: { coverLetter: true, resume: true },
  }),
  application('r-tdev', 'Директор проектного офиса', 'Т-Девелопмент', {
    appliedAt: dec(1),
    stageChangedAt: dec(1),
    whoseTurn: 'candidate',
  }),
];

export const SPISOK_APPROVED = ['r-alfa'] as const;
export const SPISOK_FORMS = [
  { applicationId: 'r-tdev', answered: 0, total: 3, receivedAt: dec(1), submittedAt: null },
];

function applied(
  id: string,
  role: string,
  company: string,
  sentDay: number,
  extra: Record<string, unknown> = {},
): Stub {
  return application(id, role, company, {
    appliedAt: dec(sentDay),
    stageChangedAt: dec(sentDay),
    vacancy: vac(role, company),
    ...extra,
  });
}

function silent(days: number, last: number): Record<string, unknown> {
  return {
    stageChangedAt: dec(last),
    whoseTurn: 'candidate',
    followUp: {
      dueAt: dec(last + 5),
      urgency: 'overdue',
      source: 'standard_schedule',
      daysSinceContact: days,
    },
  };
}

/** g20w: четырнадцать откликов на третьей неделе. */
export const THREE_WEEKS_APPLICATIONS: Stub[] = [
  applied('w-offer', 'Head of PMO', 'Медитерра Шиппинг', 3, {
    stage: 'offer',
    stageChangedAt: dec(19),
    reachedStages: ['applied', 'responded', 'interview', 'offer'],
    whoseTurn: 'candidate',
    offer: {
      applicationId: 'w-offer',
      terms: {},
      respondBy: ahead(4),
      createdAt: dec(19),
      updatedAt: dec(19),
    },
  }),
  application('w-draft', 'Руководитель проектного офиса', 'Карго Тех', {
    stage: 'saved',
    appliedAt: null,
    whoseTurn: 'candidate',
    updatedAt: dec(21),
    stageChangedAt: dec(21),
    materials: { coverLetter: false, resume: false },
  }),
  applied('w-failed', 'Директор по операциям', 'Гранд Ритейл', 18, {
    whoseTurn: 'candidate',
    deliveryReceipt: { kind: 'failure_note', value: 'Не доставлено' },
    deliveryReceiptRecordedAt: dec(20),
    stageChangedAt: dec(20),
  }),
  applied('w-auto', 'Руководитель PMO', 'Север Инвест', 17, {
    whoseTurn: 'candidate',
    stageChangedAt: dec(20),
  }),
  applied('w-ladoga', 'Руководитель проектного офиса', 'Ладога Логистик', 1, {
    stage: 'interview',
    stageChangedAt: dec(19),
    reachedStages: ['applied', 'responded', 'interview'],
    interviewScheduledAt: [dec(19)],
    whoseTurn: 'candidate',
    notes: 'Спросить про размер команды складов и бюджет на год',
  }),
  applied('w-sever', 'Операционный директор', 'Северный Терминал', 2, {
    stage: 'interview',
    stageChangedAt: dec(18),
    reachedStages: ['applied', 'responded', 'interview'],
    nearestInterview: { id: 'i-sever', scheduledAt: ahead(1), prepStatus: 'ready', round: 1 },
    interviewScheduledAt: [ahead(1)],
  }),
  applied('w-nord', 'Руководитель проектного офиса', 'Норд Девелопмент', 9, {
    stage: 'responded',
    stageChangedAt: dec(20),
    reachedStages: ['applied', 'responded'],
    whoseTurn: 'candidate',
  }),
  applied('w-alfa', 'Руководитель PMO', 'Альфа Девелопмент', 5, silent(8, 13)),
  applied('w-sfera', 'Руководитель проектов внедрения', 'Сфера Софт', 4, silent(11, 10)),
  application('w-port', 'Руководитель проектов', 'Порт Софт', {
    appliedAt: dec(3),
    ...silent(18, 3),
    vacancy: {
      title: 'Руководитель проектов',
      company: 'Порт Софт',
      url: '',
      source: 'linkedin',
    },
  }),
  applied('w-tdev', 'Директор проектного офиса', 'Т-Девелопмент', 4, {
    stage: 'rejected',
    stageChangedAt: dec(16),
    reachedStages: ['applied', 'responded'],
    whoseTurn: null,
  }),
  applied('w-agro', 'Операционный директор', 'Агро Холдинг', 6, {
    stage: 'rejected',
    stageChangedAt: dec(12),
    reachedStages: ['applied', 'responded'],
    whoseTurn: null,
  }),
  applied('w-media', 'Руководитель проектов', 'Медиа Ферма', 7, {
    stage: 'archived',
    archiveReason: 'vacancy_closed',
    stageChangedAt: dec(15),
    whoseTurn: null,
  }),
  applied('w-logist', 'Руководитель отдела закупок', 'Сфера Логистик', 2, {
    stage: 'archived',
    archiveReason: 'user',
    stageChangedAt: dec(10),
    whoseTurn: null,
  }),
];

export const THREE_WEEKS_AUTO = ['w-auto'] as const;
export const THREE_WEEKS_FORMS = [
  { applicationId: 'w-auto', answered: 0, total: 2, receivedAt: dec(20), submittedAt: null },
];

const REVIEW_GUESS = (requirement: string, profileFact: string | null) => ({
  requirement,
  quote: requirement,
  profileFact,
});

/** g22: «Мало данных для вывода»: 11 из 20, три проверки, два отказа за месяц. */
export const REVIEW_LOW_DATA = {
  state: 'low_data',
  threshold: 20,
  sentCount: 11,
  rejectedCount: 2,
  helped: null,
  firstStep: { kind: 'update_statuses', requirement: null, profileFact: null, count: 3, total: 14 },
  recommendations: [],
  checks: {
    since: new Date(Date.now() - 21 * DAY).toISOString(),
    unfinished: { count: 3, total: 14 },
    salaryBelow: { count: 3, total: 11, floor: 250000, currency: 'RUB' },
    late: { count: 4, total: 11 },
  },
  rejections: [
    {
      applicationId: 'w-tdev',
      title: 'Директор проектного офиса',
      company: 'Т-Девелопмент',
      rejectedAt: dec(16),
      guess: REVIEW_GUESS('команда от 50 человек', 'команда 40 человек'),
      candidateReason: null,
    },
    {
      applicationId: 'w-agro',
      title: 'Операционный директор',
      company: 'Агро Холдинг',
      rejectedAt: dec(12),
      guess: REVIEW_GUESS('опыт в агробизнесе', null),
      candidateReason: null,
    },
  ],
};
