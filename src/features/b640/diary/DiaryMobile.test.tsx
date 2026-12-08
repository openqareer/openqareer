// @vitest-environment jsdom
import { act, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthUser } from '../../coach/coachApi';
import { mount, type Mounted } from '../kit/testDom';
import { nodeByCode } from '../routes';
import { ShellProvider } from '../shell/ShellContext';
import { EntriesScreen } from './EntriesScreen';
import { diaryWeekStart } from '../../../../shared/careerDiaryEntries';
import { today } from './model';

/** B821: «Записи» на 390 — отличия разметки от широкого экрана. */
const api = vi.hoisted(() => ({
  listEntries: vi.fn(),
  listGoalCards: vi.fn(),
  getOverview: vi.fn(),
}));
vi.mock('./diaryApi', () => api);
vi.mock('../kit/Toast', () => ({ useToast: () => ({ show: vi.fn(), hide: vi.fn() }) }));
vi.mock('../kit/useMediaQuery', () => ({ useIsMobile: () => true, useMediaQuery: () => true }));

const DAY = today();
const WEEK = diaryWeekStart(DAY)!;
let view: Mounted | null = null;

async function open(element: ReactElement): Promise<HTMLElement> {
  const value = {
    session: { candidateId: 'candidate-1', features: { cabinetB640: true } } as AuthUser,
    path: '/app/diary',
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

beforeEach(() => {
  vi.clearAllMocks();
  api.listGoalCards.mockResolvedValue({ items: [], archived: [] });
  api.getOverview.mockResolvedValue({ platformStartedAt: null });
});
afterEach(() => {
  view?.unmount();
  view = null;
});

describe('d00 на 390', () => {
  it('записи свёрнуты, итог недели — ссылка в правку итога', async () => {
    api.listEntries.mockResolvedValue({
      items: [
        {
          id: 'e1',
          date: DAY,
          weekStart: WEEK,
          kind: 'result',
          text: 'Релиз вышел за 5 дней',
          goalId: null,
          createdAt: `${DAY}T10:00:00.000Z`,
          updatedAt: `${DAY}T10:00:00.000Z`,
        },
      ],
      nextCursor: null,
      summaries: [
        {
          weekStart: WEEK,
          achievedEntryIds: ['e1'],
          achievedNotes: [],
          blockers: 'Ждали среду',
          plan: [],
          updatedAt: `${DAY}T11:00:00.000Z`,
        },
      ],
    });
    const root = await open(<EntriesScreen node={nodeByCode('d00')!} />);
    expect(root.querySelector('.dn-e')?.hasAttribute('open')).toBe(false);
    expect(root.querySelector('a.dn-sum-m')?.getAttribute('href')).toContain(`week=${WEEK}`);
    expect(root.querySelector('details.dn-sum')).toBeNull();
  });
});
