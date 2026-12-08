// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AuthUser } from '../../coach/coachApi';
import type { HhLoginView } from '../../connections/HhConnectModal';
import { click, mount, type Mounted } from '../kit/testDom';
import { nodeByCode } from '../routes';
import { ShellProvider } from '../shell/ShellContext';
import { BillingScreen } from './BillingScreen';
import { HhLoginSheet } from './HhLoginSheet';

const api = vi.hoisted(() => ({ summary: vi.fn() }));

vi.mock('../kit/useMediaQuery', async (original) => ({
  ...(await original<typeof import('../kit/useMediaQuery')>()),
  useIsMobile: () => true,
}));
vi.mock('../../shell/candidateBillingApi', () => ({
  getCandidateBillingSummary: api.summary,
  getCandidateBillingReceipts: async () => ({ receipts: [], nextCursor: null }),
  cancelCandidateBillingRenewal: vi.fn(),
}));
vi.mock('../../shell/planRequestApi', () => ({
  listPlanRequests: async () => [],
  createPlanRequest: vi.fn(),
}));

let view: Mounted | null = null;
afterEach(() => {
  view?.unmount();
  view = null;
});

const settle = () =>
  act(async () => {
    await new Promise((done) => setTimeout(done, 0));
  });

async function openBilling(): Promise<HTMLElement> {
  const value = {
    session: { username: 'a', role: 'candidate' } as AuthUser,
    path: '/app/account/billing',
    search: '',
    match: null,
    consultantRoute: null,
    navigate: vi.fn(),
    signOut: async () => undefined,
    theme: 'light' as const,
    setTheme: vi.fn(),
  };
  view = mount(
    <div className="b640">
      <ShellProvider value={value}>
        <BillingScreen node={nodeByCode('t03')!} />
      </ShellProvider>
    </div>,
  );
  await settle();
  return view.container;
}

describe('g38: подписка на телефоне', () => {
  it('у Free путь к тарифам стоит в доке, консультанта нет', async () => {
    api.summary.mockResolvedValue({ currentPlan: 'free', subscription: null, plans: [] });
    const root = await openBilling();
    expect(root.querySelector('.act-dock a')?.textContent).toBe('Выбрать тариф');
    expect(root.textContent).not.toContain('Живой консультант');
  });

  it('у Pro рядом с датой списания сумма, отключение — нижним листом', async () => {
    api.summary.mockResolvedValue({
      currentPlan: 'pro',
      subscription: {
        status: 'active',
        autoRenew: true,
        currentPeriodEndsAt: '2026-12-31T10:00:00.000Z',
        nextChargeAt: '2027-01-01T10:00:00.000Z',
      },
      plans: [{ id: 'pro', amountKopecks: 990_000 }],
    });
    const root = await openBilling();
    expect(root.textContent).toMatch(/Следующее списание 1 января, 9\s900 ₽/u);
    click(root.querySelector<HTMLInputElement>('input[role="switch"]')!);
    await settle();
    const sheet = document.querySelector('.acc-sheet')!;
    expect(sheet.querySelector('.c5-lead')?.textContent).toBe('Pro действует до 31 декабря.');
    expect(sheet.textContent).toContain('Отключить автопродление');
  });
});

const loginView = (change: Partial<HhLoginView>): HhLoginView => ({
  isOpen: true,
  step: 'idle',
  blocked: false,
  isDesktop: true,
  selectedResumeId: '',
  importing: false,
  choiceLabel: 'Выберите резюме для импорта',
  choiceAction: 'Импортировать выбранное резюме',
  onSelect: vi.fn(),
  onImport: vi.fn(),
  onStart: vi.fn(),
  onShow: async () => true,
  onClose: vi.fn(),
  ...change,
});

async function openSheet(change: Partial<HhLoginView>): Promise<Element> {
  view = mount(
    <div className="b640">
      <HhLoginSheet view={loginView(change)} />
    </div>,
  );
  await settle();
  return document.querySelector('.hhx-sheet')!;
}
const named = (root: Element, text: string) =>
  [...root.querySelectorAll('button')].find((item) => item.textContent?.trim() === text);

describe('g34b: лист входа в hh.ru', () => {
  it('до входа: адрес, кнопка окна и «Отмена», без пометок о маршруте', async () => {
    const onStart = vi.fn();
    const onClose = vi.fn();
    const sheet = await openSheet({ onStart, onClose });
    expect(sheet.textContent).toContain('hh.ru/account/login');
    expect(sheet.textContent).not.toContain('маршрут');
    click(named(sheet, 'Открыть окно входа в hh.ru')!);
    click(named(sheet, 'Отмена')!);
    expect(onStart).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('во время входа можно вернуть окно; выбор резюме и ошибка остаются в листе', async () => {
    const waiting = await openSheet({ step: 'session_open' });
    expect(named(waiting, 'Показать окно')).toBeDefined();
    view?.unmount();
    const onImport = vi.fn();
    const chosen = await openSheet({
      step: 'session_open',
      choice: [{ id: 'r1', title: 'Директор', url: 'https://hh.ru/resume/r1' }],
      error: 'Не сохранилось',
      onImport,
    });
    expect(chosen.textContent).toContain('Не сохранилось');
    click(named(chosen, 'Импортировать выбранное резюме')!);
    expect(onImport).toHaveBeenCalledOnce();
  });
});
