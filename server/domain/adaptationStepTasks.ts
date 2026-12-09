import type {
  CareerDiaryAdaptationDetails,
  CareerDiaryAdaptationStepId,
} from '../../shared/careerDiaryCards';
import type { PlanTask } from './careerDiaryAdaptationView';
import { STEP_DAYS } from './careerDiaryAdaptationView';

/**
 * B821: задачи шагов «До выхода», «Первые две недели» и «Обустройство» по группам макета.
 * Лежат в этапе `prep`, поэтому не входят в списки 30-60-90 и в свод 30-го дня. Одна и та же
 * функция наполняет новый план и догоняет старый.
 */

const PREFIX = 'step-';
/** Предел задач в плане (`careerDiaryAdaptationPlanSchema`). */
const PLAN_MAX = 100;
const DAY_MS = 86_400_000;

type StepWithGroups = Extract<
  CareerDiaryAdaptationStepId,
  'before_start' | 'first_two_weeks' | 'settling'
>;
/** Название и срок: день на новом месте, день выхода — 1, до выхода — отрицательные. */
type Item = readonly [string, number];
interface Group {
  readonly name: string;
  readonly category: PlanTask['category'];
  readonly items: readonly Item[];
}

const TEMPLATE: Readonly<Record<StepWithGroups, readonly Group[]>> = {
  before_start: [
    {
      name: 'Уточнить у HR',
      category: 'alignment',
      items: [
        ['Дата и время выхода, куда прийти', -7],
        ['Испытательный срок: что в нём оценивают', -7],
        ['Когда выдадут пропуск, ноутбук и доступы', -4],
        ['Кто и по каким критериям принимает решение по испытательному сроку, записаны ли критерии?', -4],
        ['Почему ушёл предшественник?', -4],
        ['Есть ли согласованный штат и бюджет найма?', -4],
      ],
    },
    {
      name: 'Закрыть дела на старой работе',
      category: 'delivery',
      items: [
        ['Заявление и отработка: дата последнего дня', -23],
        ['Ответить другим работодателям с благодарностью', -21],
        ['Скрыть резюме на hh.ru', -18],
      ],
    },
    {
      name: 'Вопросы к первой встрече с руководителем',
      category: 'alignment',
      items: [
        ['Что для вас успех к 90-му дню и как он измеряется?', 2],
        ['Какие решения принимаю я, а какие нужно согласовать?', 2],
        ['Что в команде нельзя ломать в первый месяц?', 2],
      ],
    },
    {
      name: 'План первой недели',
      category: 'delivery',
      items: [
        ['Знакомство с командой и порядок работы', 2],
        ['Встречи один на один: первые 4', 4],
        ['Первый замер главного показателя', 6],
      ],
    },
  ],
  first_two_weeks: [
    {
      name: 'Доступы',
      category: 'delivery',
      items: [
        ['Почта, мессенджер, календарь', 1],
        ['Рабочие системы команды', 2],
        ['Пропуск и доступ в помещения', 2],
      ],
    },
    {
      name: 'Знакомство с командой',
      category: 'people',
      items: [
        ['Общая встреча: кто чем занят', 1],
        ['Как сейчас идёт основной процесс: по шагам', 3],
      ],
    },
    {
      name: 'Встречи один на один',
      category: 'people',
      items: [
        ['С каждым по 45 минут: что мешает, чего ждут от меня', 13],
        ['Повторять раз в 2 недели', 15],
      ],
    },
  ],
  settling: [
    {
      name: 'Документы',
      category: 'alignment',
      items: [
        ['Трудовой договор и испытательный срок', 1],
        ['Заявление на вычеты по НДФЛ', 20],
      ],
    },
    {
      name: 'Банк',
      category: 'delivery',
      items: [
        ['Зарплатная карта', 4],
        ['Перевести автоплатежи со старой карты', 35],
      ],
    },
    {
      name: 'Жильё и налоговое резидентство',
      category: 'alignment',
      items: [
        ['Жильё и дорога до работы', 14],
        ['Налоговое резидентство: не изменилось ли', 30],
      ],
    },
  ],
};

export const isStepTask = (task: { readonly id?: string }): boolean =>
  task.id?.startsWith(PREFIX) ?? false;

function dateOfDay(startDate: string, day: number): string {
  const offset = day > 0 ? day - 1 : day;
  return new Date(Date.parse(`${startDate}T00:00:00Z`) + offset * DAY_MS).toISOString().slice(0, 10);
}

export interface StepTasksResult {
  readonly tasks: PlanTask[];
  readonly details: CareerDiaryAdaptationDetails;
  readonly added: number;
}

/**
 * План с задачами шагов; `null` — добавлять нечего. Шаг, где группа уже есть, не трогается;
 * свои задачи и отметки остаются. Задачи шага, чьи дни прошли, необязательны: догон не
 * превращает «пройдено» в «идёт».
 */
export function addStepTasks(
  tasks: readonly PlanTask[],
  details: CareerDiaryAdaptationDetails,
  startDate: string,
  asOf: string,
  newId: () => string,
): StepTasksResult | null {
  const grouped = new Set(
    Object.values(details.tasks)
      .filter((task) => task.group)
      .map((task) => task.step),
  );
  const today = Math.round((Date.parse(asOf) - Date.parse(startDate)) / DAY_MS);
  const day = today >= 0 ? today + 1 : today;
  const added = (Object.keys(TEMPLATE) as StepWithGroups[])
    .filter((step) => !grouped.has(step))
    .flatMap((step) =>
      TEMPLATE[step].flatMap((group) =>
        group.items.map(([title, due]) => ({
          task: {
            id: `${PREFIX}${newId()}`,
            title,
            description: '',
            stage: 'prep' as const,
            category: group.category,
            dueDate: dateOfDay(startDate, due),
            completed: false,
            source: 'template' as const,
          },
          own: { step, group: group.name, ...(day > STEP_DAYS[step][1] ? { optional: true } : {}) },
        })),
      ),
    );
  if (added.length === 0 || tasks.length + added.length > PLAN_MAX) return null;
  return {
    tasks: [...tasks, ...added.map((item) => item.task)],
    details: {
      ...details,
      tasks: { ...details.tasks, ...Object.fromEntries(added.map((item) => [item.task.id, item.own])) },
    },
    added: added.length,
  };
}
