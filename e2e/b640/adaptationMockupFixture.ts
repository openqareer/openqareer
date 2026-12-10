import type { Page } from '@playwright/test';
import { mockAdaptation, PEOPLE, VIEW, type AdaptationCalls } from './adaptationFixture';
import { MOCKUP_CARDS } from './diaryMockupData';

/** План 30-60-90 по макету diary-plan (B813 v2): «Северный Терминал», день 34 из 90, 14 февраля 2027. */
const START = '2027-01-12';
const WORKPLACE = {
  id: 'w1',
  company: 'Северный Терминал',
  title: 'операционный директор',
  startDate: START,
  endDate: null,
  sourceExperienceId: null,
  status: 'active',
  isPrimary: true,
  createdAt: '2027-01-05T10:00:00.000Z',
  updatedAt: '2027-01-05T10:00:00.000Z',
};

interface Task {
  readonly id: string;
  readonly title: string;
  readonly stage: string;
  readonly dueDate: string;
  readonly completed: boolean;
}
const task = (
  id: string,
  title: string,
  stage: string,
  dueDate: string,
  completed: boolean,
): Task => ({
  id,
  title,
  stage,
  dueDate,
  completed,
});
const TASKS: readonly Task[] = [
  task('t1', 'Встречи один на один с 9 людьми', 'days_1_30', '2027-01-31', true),
  task('t2', 'Первый замер оборота контейнера', 'days_1_30', '2027-01-18', true),
  task('t3', 'Цели квартала от директора', 'days_1_30', '2027-01-24', true),
  task('t4', 'Убрать ручную сверку документов на въезде', 'days_31_60', '2027-01-28', true),
  task('t5', 'Свой запас запчастей для кранов', 'days_31_60', '2027-03-15', false),
  task('t6', 'Оборот в норме 4 недели подряд', 'days_31_60', '2027-02-27', false),
  task('t7', 'Встреча с директором о целях года', 'days_61_90', '2027-02-18', false),
  task('t8', 'Выбрать будущего руководителя смены', 'days_61_90', '2027-03-15', false),
  task('t9', 'Итог 90 дней для директора', 'days_61_90', '2027-04-11', false),
];

function stage(id: string, title: string, status: string, goalId: string | null) {
  const tasks = TASKS.filter((item) => item.stage === id).map((item) => ({
    ...item,
    description: '',
    source: 'template',
    step: null,
    group: null,
    goalId: null,
  }));
  return {
    stage: id,
    title,
    goalId,
    tasks,
    tasksTotal: tasks.length,
    tasksDone: tasks.filter((item) => item.completed).length,
    status,
  };
}

const PLANNING = {
  adaptationPlan: {
    id: 'plan-1',
    workplaceId: 'w1',
    startDate: START,
    createdAt: '2027-01-05T10:00:00.000Z',
    status: 'active',
    closedAt: null,
    tasks: TASKS.map((item) => ({
      ...item,
      description: '',
      category: 'delivery',
      source: 'template',
    })),
  },
};

const MOCKUP_VIEW = {
  ...VIEW,
  startDate: START,
  dayNumber: 34,
  stages: [
    stage('prep', '', 'done', null),
    stage('days_1_30', 'познакомиться с командой', 'done', null),
    stage('days_31_60', 'первый заметный результат', 'active', 'g-turn'),
    stage('days_61_90', 'цели команды на год', 'ahead', null),
  ],
  probation: { endsOn: '2027-04-12', reviewer: 'Директор' },
  firstMeeting: { ...VIEW.firstMeeting!, heldOn: '2027-01-13' },
};

const MOCKUP_PEOPLE = { ...PEOPLE, total: 18, withoutMeeting: 4 };

/** Поверх общих маршрутов адаптации: рабочее место, план, люди и цели из макета. */
export async function mockAdaptationMockup(page: Page): Promise<AdaptationCalls> {
  const calls = await mockAdaptation(page);
  const diary = '**/api/v1/candidate/career-diary';
  await page.route(`${diary}`, (route) =>
    route.fulfill({
      json: { data: { asOf: '2027-02-14', primaryWorkplace: WORKPLACE, summary: {} } },
    }),
  );
  await page.route(`${diary}/workplaces/w1`, (route) =>
    route.fulfill({ json: { data: { ...WORKPLACE, planning: PLANNING } } }),
  );
  await page.route(`${diary}/workplaces/w1/adaptation`, (route) =>
    route.fulfill({ json: { data: MOCKUP_VIEW } }),
  );
  await page.route(`${diary}/workplaces/w1/people**`, (route) =>
    route.fulfill({ json: { data: MOCKUP_PEOPLE } }),
  );
  await page.route(`${diary}/goal-cards`, (route) =>
    route.fulfill({ json: { data: { items: MOCKUP_CARDS, archived: [] } } }),
  );
  return calls;
}
