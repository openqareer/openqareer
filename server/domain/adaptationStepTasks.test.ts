import { describe, expect, it } from 'vitest';
import { EMPTY_ADAPTATION_DETAILS } from '../../shared/careerDiaryCards';
import { addStepTasks, isStepTask } from './adaptationStepTasks';
import { buildAdaptationView, type PlanTask } from './careerDiaryAdaptationView';

const START = '2027-01-12';
const flat = (over: Partial<PlanTask> = {}): PlanTask => ({
  id: 'own',
  title: 'Карта ключевых лиц',
  description: '',
  stage: 'prep',
  category: 'people',
  dueDate: '2027-01-11',
  completed: true,
  source: 'template',
  ...over,
});
let next = 0;
const ids = () => `id-${++next}`;

const view = (tasks: readonly PlanTask[], details = EMPTY_ADAPTATION_DETAILS, asOf = '2027-01-05') =>
  buildAdaptationView({ workplace: { id: 'w1', startDate: START }, tasks, details, asOf });
const groupNames = (v: ReturnType<typeof view>, id: string) =>
  v.steps.find((step) => step.id === id)!.groups.map((group) => group.name);

describe('addStepTasks: группы шагов адаптации по макету B821', () => {
  it('новый план получает группы «До выхода», «Первых двух недель» и «Обустройства»', () => {
    const added = addStepTasks([], EMPTY_ADAPTATION_DETAILS, START, '2027-01-05', ids)!;
    const result = view(added.tasks, added.details);
    expect(groupNames(result, 'before_start')).toEqual([
      'Уточнить у HR',
      'Закрыть дела на старой работе',
      'Вопросы к первой встрече с руководителем',
      'План первой недели',
    ]);
    expect(groupNames(result, 'first_two_weeks')).toEqual([
      'Доступы',
      'Знакомство с командой',
      'Встречи один на один',
    ]);
    expect(groupNames(result, 'settling')).toEqual([
      'Документы',
      'Банк',
      'Жильё и налоговое резидентство',
    ]);
    expect(added.tasks.every((task) => isStepTask(task) && task.stage === 'prep')).toBe(true);
    expect(added.tasks[0]).toMatchObject({
      title: 'Дата и время выхода, куда прийти',
      dueDate: '2027-01-05',
      completed: false,
    });
  });

  it('догон: свои задачи и отметки остаются, задачи без группы идут после групп', () => {
    const added = addStepTasks([flat()], EMPTY_ADAPTATION_DETAILS, START, '2027-01-05', ids)!;
    expect(added.tasks[0]).toEqual(flat());
    expect(groupNames(view(added.tasks, added.details), 'before_start').at(-1)).toBeNull();
  });

  it('повторно ничего не добавляет', () => {
    const first = addStepTasks([], EMPTY_ADAPTATION_DETAILS, START, '2027-01-05', ids)!;
    expect(addStepTasks(first.tasks, first.details, START, '2027-01-05', ids)).toBeNull();
  });

  it('шаг, где группа уже есть, не дополняется', () => {
    const details = { ...EMPTY_ADAPTATION_DETAILS, tasks: { own: { step: 'settling' as const, group: 'Банк' } } };
    const added = addStepTasks([flat()], details, START, '2027-01-05', ids)!;
    expect(groupNames(view(added.tasks, added.details), 'settling')).toEqual(['Банк']);
  });

  it('догон не отменяет «пройдено» у шага, чьи дни уже прошли', () => {
    const asOf = '2027-03-01';
    const added = addStepTasks([flat()], EMPTY_ADAPTATION_DETAILS, START, asOf, ids)!;
    const result = view(added.tasks, added.details, asOf);
    for (const id of ['before_start', 'first_two_weeks', 'settling']) {
      expect(result.steps.find((step) => step.id === id)!.status, id).toBe('done');
    }
  });

  it('не выходит за предел плана в 100 задач', () => {
    const full = Array.from({ length: 95 }, (_, n) => flat({ id: `t${n}` }));
    expect(addStepTasks(full, EMPTY_ADAPTATION_DETAILS, START, '2027-01-05', ids)).toBeNull();
  });
});
