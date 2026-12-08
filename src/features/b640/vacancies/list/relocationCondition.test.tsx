// @vitest-environment jsdom
import { act, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, type Mounted } from '../../kit/testDom';
import { EMPTY_FILTERS } from './filterModel';
import { ListScreen } from './ListScreen';

/** B839: условие профиля «Только где помогают с переездом» видно там, где действует. */
const api = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn() }));
vi.mock('../../../coach/coachApi', async (original) => ({
  ...(await original<object>()),
  getDecisionProfile: api.get,
  putDecisionProfile: api.put,
}));
const screen = vi.hoisted(() => ({
  wide: true,
  search: '',
  list: {} as Record<string, unknown>,
  toast: vi.fn(),
  refresh: vi.fn(),
  restart: vi.fn(),
}));
vi.mock('./useWideList', () => ({ useWideList: () => screen.wide }));
vi.mock('./useVacancyList', () => ({ useVacancyList: () => screen.list, isNarrowed: () => false }));
vi.mock('../vacancyLinks', () => ({ useVacancyLinks: () => ({ byCluster: new Map() }) }));
vi.mock('./useRowInteractions', () => ({ useRowInteractions: () => ({ hiddenIds: new Set() }) }));
vi.mock('./useHiddenSection', () => ({ useHiddenSection: () => ({ show: false, hidden: {} }) }));
vi.mock('./useOwnSection', () => ({ useOwnSection: () => ({ items: [], panelOpen: false }) }));
vi.mock('./useTriage', () => ({
  useTriage: () => ({ active: false, clearResult: () => undefined, start: () => undefined }),
}));
vi.mock('./usePoolRetry', () => ({ usePoolRetry: () => false }));
vi.mock('./TriageParts', () => ({ ReviewButton: () => null, useReviewDeepLink: () => undefined }));
vi.mock('./TriagePanel', () => ({ TriagePanel: () => null }));
vi.mock('./RoleLimitLine', () => ({ RoleLimitLine: () => null }));
vi.mock('./SkillLine', () => ({ SkillLine: () => null }));
vi.mock('./FilterSheet', () => ({ FilterSheet: () => null }));
vi.mock('./OwnVacancyPanel', () => ({ OwnAddButton: () => null, OwnVacancyPanel: () => null }));
vi.mock('./WideParts', async (original) => ({
  ...(await original<object>()),
  WideHidden: () => null,
  WideFoot: () => null,
}));
vi.mock('../../shell/ShellContext', () => ({
  useShell: () => ({ search: screen.search, navigate: () => undefined }),
}));
vi.mock('../../kit', async (original) => ({
  ...(await original<object>()),
  Link: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
  useToast: () => ({ show: screen.toast, hide: () => undefined }),
}));

const LABEL = 'Только где помогают с переездом';
const EMPTY_TEXT = `С условием «${LABEL}» вакансий нет`;
const PROFILE = { citizenship: [], languages: [], workFormats: [] };

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let view: Mounted | null = null;

function list(over: Record<string, unknown> = {}) {
  return {
    pool: { matched: [], loading: false, failed: false, refresh: screen.refresh },
    filters: EMPTY_FILTERS,
    options: { roles: [], locations: [], formats: [] },
    currency: 'RUB',
    all: [],
    visible: [],
    count: 0,
    countKnown: true,
    blockers: [],
    hunting: false,
    server: { active: false, status: 'idle', restart: screen.restart },
    setFilters: () => undefined,
    resetFilters: () => undefined,
    ...over,
  };
}

beforeEach(() => {
  screen.wide = true;
  screen.search = '';
  screen.list = list();
  api.get.mockResolvedValue({ ...PROFILE, relocationHelpOnly: true });
  api.put.mockResolvedValue(undefined);
});

afterEach(() => {
  view?.unmount();
  view = null;
  vi.resetAllMocks();
});

async function open(): Promise<HTMLElement> {
  await act(async () => {
    view = mount(<ListScreen />);
  });
  return view!.container;
}

const button = (box: HTMLElement, name: string) =>
  [...box.querySelectorAll('button')].find(
    (node) => node.getAttribute('aria-label') === name || node.textContent?.trim() === name,
  );

async function press(box: HTMLElement, name: string): Promise<void> {
  const node = button(box, name);
  expect(node, name).toBeDefined();
  await act(async () => node!.click());
}

describe('условие «помогают с переездом» на экране «Вакансии»', () => {
  it('профиль без поля: ни чипа, ни «Снять условие»', async () => {
    api.get.mockResolvedValue(PROFILE);
    const box = await open();
    expect(box.textContent).not.toContain(LABEL);
    expect(box.textContent).toContain('Подходящих вакансий пока нет');
  });

  it('1440: чип в строке фильтров снимается одним нажатием и перечитывает подборку', async () => {
    const box = await open();
    const bar = box.querySelector<HTMLElement>('[aria-label="Фильтры вакансий"]')!;
    expect(bar.textContent).toContain(LABEL);
    await press(bar, `Убрать: ${LABEL}`);
    expect(api.put).toHaveBeenCalledWith({ ...PROFILE, relocationHelpOnly: false });
    expect(screen.refresh).toHaveBeenCalledTimes(1);
    expect(box.textContent).not.toContain(LABEL);
  });

  it('768–1099 и 390: тот же чип с крестиком в ряду выбранных фильтров', async () => {
    screen.wide = false;
    const box = await open();
    const chips = box.querySelector<HTMLElement>('[aria-label="Выбранные фильтры"]')!;
    expect(chips.textContent).toContain(LABEL);
    await press(chips, `Убрать: ${LABEL}`);
    expect(api.put).toHaveBeenCalledWith({ ...PROFILE, relocationHelpOnly: false });
    // Список с другим порядком читается сервером заново, а не остаётся суженным.
    expect(screen.restart).toHaveBeenCalledTimes(1);
  });

  it('«Вакансии по роли»: у чипа условия крестик есть', async () => {
    screen.search = '?role=Product%20Manager';
    const box = await open();
    expect(button(box, `Убрать: ${LABEL}`)).toBeDefined();
  });

  it('без опыта в профиле чип стоит в ряду фильтров карточки', async () => {
    const row = { explanation: { fitView: { result: { reason: 'no_eligible_facts' } } } };
    screen.list = list({ pool: { matched: [row], loading: false, failed: false } });
    const box = await open();
    expect(box.textContent).toContain('Опыта в профиле нет');
    expect(button(box, `Убрать: ${LABEL}`)).toBeDefined();
  });

  it.each([
    ['1440', true],
    ['390', false],
  ])('%s, пусто: называет причину и снимает условие', async (_width, wide) => {
    screen.wide = wide;
    screen.list = list({ blockers: [{ kind: 'roles', label: 'роли' }] });
    const box = await open();
    expect(box.textContent).toContain(EMPTY_TEXT);
    await press(box, 'Снять условие');
    expect(api.put).toHaveBeenCalledWith({ ...PROFILE, relocationHelpOnly: false });
    expect(screen.refresh).toHaveBeenCalledTimes(1);
  });

  it('пусто и выбраны свои фильтры: «Снять условие» рядом с ними', async () => {
    screen.list = list({ blockers: [{ kind: 'money', label: 'Деньги' }] });
    const box = await open();
    expect(button(box, 'Снять: Деньги')).toBeDefined();
    await press(box, 'Снять условие');
    expect(api.put).toHaveBeenCalledTimes(1);
  });

  it('не сохранилось: тост, условие остаётся, подборка не перечитана', async () => {
    api.put.mockRejectedValue(new Error('500'));
    const box = await open();
    await press(box, 'Снять условие');
    expect(screen.toast).toHaveBeenCalledWith({
      text: 'Не удалось снять условие. Попробуйте ещё раз.',
    });
    expect(screen.refresh).not.toHaveBeenCalled();
    expect(button(box, 'Снять условие')).toBeDefined();
  });
});
