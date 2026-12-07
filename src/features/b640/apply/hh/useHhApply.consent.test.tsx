// @vitest-environment jsdom
import { act, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { click, mount, type Mounted } from '../../kit/testDom';

const api = vi.hoisted(() => ({ startHhApply: vi.fn(), finishHhApply: vi.fn() }));
const desktop = vi.hoisted(() => ({ runHhApplyInSession: vi.fn(), readHhApplyWindow: vi.fn() }));
vi.mock('./hhSessionApi', () => api);
vi.mock('./hhDesktop', () => desktop);

const { useHhApply } = await import('./useHhApply');

function Harness() {
  const [resumeId, setResumeId] = useState('resume-a');
  const apply = useHhApply({
    vacancyId: 'cluster-1',
    resumeId,
    vacancyTitle: 'Директор по данным',
    employer: 'Ромашка',
    applicationId: 'app-1',
    cardId: 'card-1',
    letter: 'Здравствуйте',
    uniqueResumeTitle: 'CDO',
    onSent: async () => undefined,
    onForm: async () => undefined,
  });
  return (
    <>
      <p>{apply.state.kind}</p>
      <button onClick={apply.ask}>ask</button>
      <button onClick={apply.confirm}>confirm</button>
      <button onClick={apply.agree}>agree</button>
      <button onClick={() => setResumeId('resume-b')}>other</button>
    </>
  );
}

let view: Mounted | null = null;
afterEach(() => {
  view?.unmount();
  view = null;
});
beforeEach(() => {
  vi.resetAllMocks();
  api.startHhApply.mockResolvedValue({ attemptId: 'att-1' });
  api.finishHhApply.mockResolvedValue(undefined);
  desktop.readHhApplyWindow.mockRejectedValue(new Error('session_window_missing'));
  desktop.runHhApplyInSession.mockResolvedValue({ outcome: 'failed', failureCode: 'visibility_warning' });
});

async function press(name: string): Promise<void> {
  click([...document.querySelectorAll('button')].find((item) => item.textContent === name)!);
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

const shown = () => document.querySelector('p')!.textContent;

describe('согласие hh.ru принадлежит паре «вакансия и резюме»', () => {
  it('вопрос о прежнем резюме снимается при смене: «да» без нового вопроса не уходит', async () => {
    view = mount(<Harness />);
    await press('ask');
    await press('confirm');
    expect(shown()).toBe('question');
    await press('other');
    expect(shown()).toBe('idle');
    await press('agree');
    expect(desktop.runHhApplyInSession).toHaveBeenCalledOnce();
  });

  it('уже данное «да» не переносится на другое резюме', async () => {
    view = mount(<Harness />);
    await press('ask');
    await press('confirm');
    await press('agree');
    await press('other');
    await press('ask');
    await press('confirm');
    const last = desktop.runHhApplyInSession.mock.lastCall![0];
    expect(last.resumeId).toBe('resume-b');
    expect(last.agreedVisibility).toBeUndefined();
  });
});
