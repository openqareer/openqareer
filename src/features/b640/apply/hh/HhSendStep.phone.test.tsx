// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { click, mount, type Mounted } from '../../kit/testDom';

vi.stubGlobal('matchMedia', () => ({
  matches: true,
  addEventListener: () => undefined,
  removeEventListener: () => undefined,
}));
import type { ApplyHead } from '../model/applyModel';

const api = vi.hoisted(() => ({
  getHhResumes: vi.fn(),
  saveHhResumes: vi.fn(),
  chooseHhResumeFor: vi.fn(),
  getHhResumeReview: vi.fn(),
  getHhResumeEdits: vi.fn(),
  startHhApply: vi.fn(),
  finishHhApply: vi.fn(),
}));
const desktop = vi.hoisted(() => ({
  openHhSignIn: vi.fn(),
  showHhResponse: vi.fn(),
  showHhCaptcha: vi.fn(),
  readHhResumes: vi.fn(),
  readHhResumeContent: vi.fn(),
  summaryOf: vi.fn((item: { id: string; title: string }) => ({ id: item.id, title: item.title })),
  runHhApplyInSession: vi.fn(),
  readHhApplyWindow: vi.fn(),
}));
vi.mock('./hhSessionApi', () => api);
vi.mock('../../../../services/desktop/desktopBridge', async (original) => ({
  ...(await original<object>()),
  isTauriEnvironment: () => true,
}));
vi.mock('./hhDesktop', () => desktop);
// Темп чтения страниц hh.ru проверяет hhResumeReading.test.ts; здесь читаем без пауз.
vi.mock('./hhResumeReading', () => ({
  forReview: (content: unknown) => content,
  readResumesForReview: async (items: Array<{ id: string; title: string }>) =>
    Promise.all(items.map((item) => desktop.readHhResumeContent(item))),
}));
vi.mock('../../shell/Link', () => ({
  Link: ({ to, children, className }: { to: string; children: unknown; className?: string }) => (
    <a href={to} className={className}>
      {children as never}
    </a>
  ),
}));

const { HhSendStep } = await import('./HhSendStep');

const head = { title: 'Директор по данным', company: 'Ромашка', url: 'https://hh.ru/vacancy/123' } as ApplyHead;
const snapshot = {
  resumes: [{ id: 'abc1', title: 'CDO' }],
  selected: { id: 'abc1', title: 'CDO', text: 'Опыт' },
  readAt: '2026-11-18T10:00:00.000Z',
};

let view: Mounted | null = null;
afterEach(() => {
  view?.unmount();
  view = null;
});
beforeEach(() => {
  vi.resetAllMocks();
  onForm.mockResolvedValue(undefined);
  desktop.summaryOf.mockImplementation((item) => ({ id: item.id, title: item.title }));
  api.getHhResumes.mockResolvedValue(snapshot);
  api.chooseHhResumeFor.mockResolvedValue(snapshot);
  desktop.readHhResumeContent.mockRejectedValue(new Error('hh_resume_not_read'));
  api.getHhResumeEdits.mockResolvedValue({ resumeId: 'abc1', vacancyId: 'cluster-1', edits: [] });
  api.startHhApply.mockResolvedValue({ attemptId: 'att-1', remainingToday: 14 });
  api.finishHhApply.mockResolvedValue(undefined);
  desktop.runHhApplyInSession.mockResolvedValue({ outcome: 'sent', failureCode: null });
  desktop.readHhApplyWindow.mockRejectedValue(new Error('session_window_missing'));
});

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

const onForm = vi.fn();
const confirmSend = async () => {
  click(button('Отправить отклик'));
  click([...document.querySelectorAll('button')].find((item) => item.textContent === 'Отправить')!);
  await settle();
};

async function render(onSent = vi.fn().mockResolvedValue(undefined), onLetter = vi.fn()) {
  view = mount(
    <HhSendStep
      vacancyId="cluster-1"
      hhVacancyId="123"
      head={head}
      applicationId="app-1"
      approvedLabel="одобрено 18.11"
      letterText="Здравствуйте"
      onSent={onSent}
      form={null}
      onForm={onForm}
      onLetter={onLetter}
    />,
  );
  await settle();
  return onSent;
}

function button(text: string): HTMLButtonElement {
  const found = [...document.querySelectorAll('button')].find((item) => item.textContent?.includes(text));
  if (!found) throw new Error(`нет кнопки «${text}»`);
  return found as HTMLButtonElement;
}

const checkboxes = () => [...document.querySelectorAll<HTMLInputElement>('.ap-asks input')];
const asked = () => [...document.querySelectorAll('.ap-asks label')].map((item) => item.textContent);
const refuse = (failureCode: string) =>
  desktop.runHhApplyInSession.mockResolvedValueOnce({ outcome: 'failed', failureCode });

describe('B843: вопросы hh.ru перед откликом на 390 — галочками (g06z)', () => {
  it('ответы копятся и уходят тем же вызовом по «Отправить отклик»', async () => {
    refuse('relocation_warning');
    refuse('consent_required');
    await render();
    await confirmSend();
    expect(asked()).toEqual(['Вакансия в другой стране. Всё равно откликнуться']);
    expect(checkboxes()[0]!.checked).toBe(false);

    click(checkboxes()[0]!);
    click(button('Отправить отклик'));
    await settle();
    expect(desktop.runHhApplyInSession).toHaveBeenLastCalledWith(
      expect.objectContaining({ agreedRelocation: true }),
    );
    expect(asked()).toEqual([
      'Вакансия в другой стране. Всё равно откликнуться',
      'Согласен на обработку персональных данных работодателем',
    ]);
    expect(checkboxes().map((item) => item.checked)).toEqual([true, false]);

    click(checkboxes()[1]!);
    click(button('Отправить отклик'));
    await settle();
    expect(desktop.runHhApplyInSession).toHaveBeenLastCalledWith(
      expect.objectContaining({ agreedRelocation: true, consent: true }),
    );
  });

  it('без галочки «Отправить отклик» снова спрашивает подтверждение, согласие не уходит', async () => {
    refuse('visibility_warning');
    await render();
    await confirmSend();
    click(button('Отправить отклик'));
    await settle();
    expect(desktop.runHhApplyInSession).toHaveBeenCalledOnce();
    expect(document.body.textContent).toContain('Отправить отклик на hh.ru?');
  });
});
