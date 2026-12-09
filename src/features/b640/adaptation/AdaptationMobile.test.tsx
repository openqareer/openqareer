// @vitest-environment jsdom
import { act, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthUser } from '../../coach/coachApi';
import { click, mount, type Mounted } from '../kit/testDom';
import { nodeByCode } from '../routes';
import { ShellProvider } from '../shell/ShellContext';
import { PeopleScreen } from './PeopleScreen';
import { PlanScreen } from './PlanScreen';
import { ResultsScreen } from './ResultsScreen';

/** B821: «Карта людей» и «Итоги» на 390 — отличия разметки от широкого экрана. */
const api = vi.hoisted(() => ({
  getOverview: vi.fn(),
  getWorkplace: vi.fn(),
  getAdaptation: vi.fn(),
  ensureStepTasks: vi.fn(),
  getPeople: vi.fn(),
  addPerson: vi.fn(),
}));
vi.mock('./adaptationApi', () => api);
const checks = vi.hoisted(() => ({ getResults90: vi.fn(), getDay30: vi.fn() }));
vi.mock('./checkpointsApi', () => checks);
const diary = vi.hoisted(() => ({ listGoalCards: vi.fn(), listEntries: vi.fn() }));
vi.mock('../diary/diaryApi', () => diary);
vi.mock('../kit/useMediaQuery', () => ({ useIsMobile: () => true, useMediaQuery: () => true }));

const WORKPLACE = {
  id: 'w1',
  company: 'Вектор Банк',
  title: 'руководитель разработки',
  startDate: '2026-12-01',
  status: 'active',
};
const PLAN = {
  id: 'p1',
  workplaceId: 'w1',
  startDate: '2026-12-01',
  createdAt: '2026-11-14T10:00:00.000Z',
  status: 'active',
  closedAt: null,
  tasks: [],
};
const VIEW = {
  workplaceId: 'w1',
  hasPlan: true,
  startDate: '2026-12-01',
  dayNumber: 34,
  stages: [],
  steps: [],
  probation: { endsOn: null, reviewer: null },
  firstMeeting: null,
  relocated: null,
};
const PERSON = {
  id: 'p1',
  name: 'Илья',
  role: 'ведущий разработчик',
  group: 'Команда',
  cadence: 'biweekly',
  headcount: 1,
  lastMetOn: null,
  meeting: null,
  createdAt: '',
  status: 'none',
};
const PEOPLE = {
  workplaceId: 'w1',
  total: 1,
  withoutMeeting: 1,
  nextMeeting: null,
  groups: [{ name: 'Команда', headcount: 1, people: [PERSON] }],
};

let view: Mounted | null = null;
async function open(element: ReactElement): Promise<HTMLElement> {
  const value = {
    session: { candidateId: 'c', features: { cabinetB640: true } } as AuthUser,
    path: '/app/diary/adaptation',
    search: '',
    match: null,
    consultantRoute: null,
    navigate: vi.fn(),
    signOut: async () => undefined,
    theme: 'light' as const,
    setTheme: () => undefined,
  };
  view = mount(<ShellProvider value={value}>{element}</ShellProvider>);
  for (let turn = 0; turn < 2; turn += 1) {
    await act(async () => {
      await new Promise((done) => setTimeout(done, 0));
    });
  }
  return view.container;
}

function typeInto(field: Element | null, value: string): void {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(field, value);
    field?.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  api.getOverview.mockResolvedValue({ primaryWorkplace: WORKPLACE });
  api.getWorkplace.mockResolvedValue({ ...WORKPLACE, planning: { adaptationPlan: PLAN } });
  api.getAdaptation.mockResolvedValue(VIEW);
  api.ensureStepTasks.mockResolvedValue({ added: 0 });
  api.getPeople.mockResolvedValue(PEOPLE);
  diary.listGoalCards.mockResolvedValue({ items: [], archived: [] });
  diary.listEntries.mockResolvedValue({ items: [] });
  checks.getDay30.mockRejectedValue(new Error('нет проверки'));
});
afterEach(() => {
  view?.unmount();
  view = null;
  document.body.innerHTML = '';
});

describe('390: карта людей', () => {
  it('«Добавить человека» стоит в карточке под заголовком, а не в нижней полосе', async () => {
    const page = await open(<PeopleScreen node={nodeByCode('d01d')!} />);
    expect(page.querySelector('.lead .ap-add button')?.textContent).toContain('Добавить человека');
    expect(page.querySelector('.actions.m-commit')?.textContent).not.toContain('Добавить человека');
  });

  it('кнопка из карточки открывает форму, и человек сохраняется на карте', async () => {
    api.addPerson.mockResolvedValue(PEOPLE);
    const page = await open(<PeopleScreen node={nodeByCode('d01d')!} />);
    click(page.querySelector('.lead .ap-add button'));
    typeInto(document.querySelector('#pp-name'), 'Анна');
    typeInto(document.querySelector('#pp-group'), 'Команда');
    const save = [...document.querySelectorAll('button')].find(
      (b) => b.textContent === 'Сохранить',
    );
    await act(async () => click(save ?? null));
    expect(api.addPerson).toHaveBeenCalledWith('w1', expect.objectContaining({ name: 'Анна' }));
  });
});

describe('390: итоги 90 дней', () => {
  it('переходы дальше — в первой карточке; без текста разговора пустой карточки нет', async () => {
    checks.getResults90.mockResolvedValue({
      workplaceId: 'w1',
      periodFrom: '2026-12-01',
      periodTo: '2027-02-28',
      items: [{ goalId: 'g1', title: 'Срок релиза', line: 'с 14 до 5 дней', status: 'done' }],
      resumeText: '',
      talkText: '',
    });
    const page = await open(<ResultsScreen node={nodeByCode('d04')!} />);
    expect(page.querySelector('.lead .dn-links')?.textContent).toContain('Что дальше в роли');
    expect(page.querySelectorAll('.dn-links')).toHaveLength(1);
    expect(page.querySelector('section[aria-label="Что дальше"]')).toBeNull();
  });

  it('отметка у строки убирает цель из переноса; без отмеченных кнопка не нажимается', async () => {
    const card = (id: string) => ({
      id,
      risk: { status: 'achieved' },
      details: { transfer: null },
      indicators: [],
    });
    diary.listGoalCards.mockResolvedValue({ items: [card('g1'), card('g2')], archived: [] });
    checks.getResults90.mockResolvedValue({
      workplaceId: 'w1',
      periodFrom: '2026-12-01',
      periodTo: '2027-02-28',
      items: [
        { goalId: 'g1', title: 'Срок релиза', line: 'с 14 до 5 дней', status: 'done' },
        { goalId: 'g2', title: 'Найм', line: 'с 0 до 2', status: 'done' },
        { goalId: 'g3', title: 'Инциденты', line: 'с 6 до 3', status: 'behind' },
      ],
      resumeText: '',
      talkText: '',
    });
    const page = await open(<ResultsScreen node={nodeByCode('d04')!} />);
    const box = (id: string) => page.querySelector<HTMLInputElement>(`#rs-${id}`);
    const add = () =>
      [...document.querySelectorAll('button')].find((b) => b.textContent === 'Добавить в профиль')!;
    expect(box('g3')?.disabled).toBe(true);
    click(box('g1'));
    expect(box('g1')?.checked).toBe(false);
    expect(box('all')?.checked).toBe(false);
    expect(add().disabled).toBe(false);
    click(box('g2'));
    expect(add().disabled).toBe(true);
    click(box('all'));
    expect(box('g1')?.checked).toBe(true);
    expect(add().disabled).toBe(false);
  });
});

describe('390: план — запись у задачи', () => {
  it('у задачи с записью по её цели — ссылка на запись, у остальных её нет', async () => {
    const task = (id: string, goalId: string | null) => ({
      id,
      title: id,
      description: '',
      stage: 'days_1_30',
      category: 'delivery',
      dueDate: '2027-01-15',
      completed: false,
      source: 'template',
      goalId,
    });
    api.getAdaptation.mockResolvedValue({
      ...VIEW,
      stages: [
        {
          stage: 'days_1_30',
          title: '',
          goalId: null,
          status: 'active',
          tasksTotal: 2,
          tasksDone: 0,
          tasks: [task('с целью', 'g1'), task('без цели', null)],
        },
      ],
    });
    diary.listEntries.mockResolvedValue({
      items: [
        { id: 'e2', date: '2027-01-20', goalId: 'g1' },
        { id: 'e1', date: '2027-01-13', goalId: 'g1' },
      ],
    });
    const page = await open(<PlanScreen node={nodeByCode('d01')!} />);
    const links = page.querySelectorAll('.dn-task a');
    expect(links).toHaveLength(1);
    expect(links[0]?.getAttribute('aria-label')).toBe('Запись: 20 января');
    expect(links[0]?.getAttribute('href')).toBe('/app/diary/goals/g1');
  });
});
