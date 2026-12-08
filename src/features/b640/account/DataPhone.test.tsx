// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthUser } from '../../coach/coachApi';
import { click, mount, type Mounted } from '../kit/testDom';
import { nodeByCode } from '../routes';
import { ShellProvider } from '../shell/ShellContext';
import { DataScreen } from './DataScreen';

const api = vi.hoisted(() => ({
  exportData: vi.fn(),
  download: vi.fn(),
  getAutomation: vi.fn(),
  pauseAutomation: vi.fn(),
  getDeletion: vi.fn(),
}));

vi.mock('../kit', async (original) => ({
  ...(await original<typeof import('../kit')>()),
  useIsMobile: () => true,
}));
vi.mock('../../account/accountCapabilityConsentApi', () => ({
  getAccountCapabilityConsents: async () => [],
  grantAccountCapabilityConsent: vi.fn(),
  revokeAccountCapabilityConsent: vi.fn(),
}));
vi.mock('../../automation/automationApi', () => ({
  getCandidateAutomation: api.getAutomation,
  pauseCandidateAutomation: api.pauseAutomation,
  resumeCandidateAutomation: vi.fn(),
}));
vi.mock('../platforms/linkedin/linkedinQueueApi', () => ({ countScheduledPosts: async () => 0 }));
vi.mock('../../vacancies/recruiterContactsApi', () => ({
  getSearchConsent: async () => ({ granted: true }),
  setSearchConsent: vi.fn(),
}));
vi.mock('../../coach/coachApi', async (original) => ({
  ...(await original<typeof import('../../coach/coachApi')>()),
  exportCandidateData: api.exportData,
}));
vi.mock('../../resume/resumeExport', () => ({ triggerFileDownload: api.download }));
vi.mock('./accountDeletionApi', () => ({
  getAccountDeletion: api.getDeletion,
  requestAccountDeletion: vi.fn(),
}));

let view: Mounted | null = null;
const setTheme = vi.fn();

async function open(): Promise<HTMLElement> {
  const value = {
    session: { username: 'a', role: 'candidate' } as AuthUser,
    path: '/app/account/data',
    search: '',
    match: null,
    consultantRoute: null,
    navigate: vi.fn(),
    signOut: async () => undefined,
    theme: 'light' as const,
    setTheme,
  };
  view = mount(
    <ShellProvider value={value}>
      <DataScreen node={nodeByCode('n05')!} />
    </ShellProvider>,
  );
  await act(async () => {
    await new Promise((done) => setTimeout(done, 0));
  });
  return view.container;
}

const button = (root: Element, text: string) =>
  [...root.querySelectorAll('button')].find((item) => item.textContent?.trim() === text) ?? null;
const sheet = () => document.querySelector('.pf-dialog.acc-sheet');
const bullets = () => sheet()?.querySelectorAll('.c5-list li').length;

beforeEach(() => {
  api.getAutomation.mockResolvedValue({ settings: { enabled: true, pausedUntil: null } });
  api.getDeletion.mockResolvedValue(null);
});
afterEach(() => {
  view?.unmount();
  view = null;
});

describe('g37: согласия и данные на телефоне', () => {
  it('короткая подпись выгрузки; удаление — лист снизу, строка про автоотклики при включённых', async () => {
    const root = await open();
    expect(root.textContent).toContain('Файл JSON');
    expect(root.textContent).not.toContain('со всеми данными профиля');
    act(() => click(button(root, 'Удалить аккаунт')));
    expect(sheet()).not.toBeNull();
    expect(bullets()).toBe(4);
  });

  it('g37b: автоотклики выключены — останавливать нечего, строки о них нет', async () => {
    api.getAutomation.mockResolvedValue({ settings: { enabled: false, pausedUntil: null } });
    const root = await open();
    act(() => click(button(root, 'Удалить аккаунт')));
    expect(bullets()).toBe(3);
  });

  it('g37c: «Остановить всё» — лист с «Отмена», пауза только после подтверждения', async () => {
    const root = await open();
    act(() => click(button(root, 'Остановить всё')));
    expect(button(sheet()!, 'Отмена')).not.toBeNull();
    expect(sheet()!.querySelector('.acc-sheet-acts .ico')).toBeNull();
    expect(api.pauseAutomation).not.toHaveBeenCalled();
  });

  it('g37d: после запроса — только срок, способ вернуть и «Выйти» над навигацией', async () => {
    api.getDeletion.mockResolvedValue({
      requestedAt: '2026-11-19T10:00:00.000Z',
      purgeAfter: '2026-12-19T10:00:00.000Z',
    });
    const root = await open();
    expect(root.querySelector('.dlx-gone .set-row h3.set-t')?.textContent).toContain('Аккаунт удалится');
    expect(button(root, 'Выйти')?.closest('.act-dock')).not.toBeNull();
  });
});

const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 0))));

describe('g39z: состояния выгрузки и раздела на телефоне', () => {
  it('готовится и сохранён — в подписи строки, повтор кнопкой «Скачать ещё раз»', async () => {
    let finish: (value: object) => void = () => undefined;
    api.exportData.mockReturnValue(new Promise((done) => (finish = done)));
    api.download.mockResolvedValue(null);
    const root = await open();
    click(button(root, 'Скачать мои данные'));
    expect(root.textContent).toContain('Выгрузка готовится');
    finish({});
    await settle();
    expect(root.textContent).toContain('Файл сохранён: openqareer-candidate-export.json');
    expect(button(root, 'Скачать ещё раз')).not.toBeNull();
  });

  it('не получилась — карточка с «Повторить», повтор запрашивает выгрузку заново', async () => {
    api.exportData.mockReset().mockRejectedValue(new Error('x'));
    const root = await open();
    click(button(root, 'Скачать мои данные'));
    await settle();
    const card = root.querySelector('.stx-err');
    expect(card?.textContent).toContain('Выгрузка не получилась');
    click(button(card!, 'Повторить'));
    await settle();
    expect(api.exportData).toHaveBeenCalledTimes(2);
  });

  it('раздел не загрузился — карточка с «Повторить»', async () => {
    const consents = api.getDeletion;
    consents.mockImplementation(() => {
      throw new Error('x');
    });
    const root = await open();
    expect(root.querySelector('.stx-err')?.textContent).toContain('Раздел не загрузился');
  });
});
