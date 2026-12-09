import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatRequestTask } from '../../../../../shared/applicationChat';
import { claimChatRequest, listChatRequests, reportChatRequest } from '../data/applicationChatApi';
import { logConnectorDiagnostic } from '../../../connections/connectorSession';
import { runHhChatRequestsOnce, type HhChatDriver } from './hhChatPoller';

vi.mock('../data/applicationChatApi', () => ({
  claimChatRequest: vi.fn(),
  listChatRequests: vi.fn(),
  reportChatRequest: vi.fn(() => Promise.resolve()),
  saveApplicationChat: vi.fn(),
}));

vi.mock('../../../connections/connectorSession', () => ({ logConnectorDiagnostic: vi.fn() }));

const diagnostic = vi.mocked(logConnectorDiagnostic);
const list = vi.mocked(listChatRequests);
const claim = vi.mocked(claimChatRequest);
const report = vi.mocked(reportChatRequest);
const task = (id: string, kind: ChatRequestTask['kind'] = 'reply'): ChatRequestTask => ({
  id,
  applicationId: 'a-1',
  kind,
  chatId: '42',
  text: kind === 'reply' ? 'В четверг.' : '',
});
const queued = (...ids: string[]) =>
  list.mockResolvedValue(ids.map((id) => ({ id, applicationId: 'a-1', kind: 'reply' as const })));

const driver = (outcome = 'sent', ready = true, free = true): HhChatDriver => ({
  free: vi.fn(() => Promise.resolve(free)),
  ready: vi.fn(() => Promise.resolve(ready)),
  send: vi.fn(() => Promise.resolve(outcome)),
  open: vi.fn(() => Promise.resolve(true)),
  confirm: vi.fn(() => Promise.resolve()),
});

beforeEach(() => {
  list.mockReset();
  claim.mockReset();
  report.mockClear();
  diagnostic.mockClear();
});

describe('B795 hhChatPoller', () => {
  it('does not touch the platform window when there is nothing to do', async () => {
    queued();
    const window = driver();
    await runHhChatRequestsOnce(window);
    expect(window.ready).not.toHaveBeenCalled();
  });

  it('sends a claimed reply once and reports it done', async () => {
    queued('r-1');
    claim.mockResolvedValue(task('r-1'));
    const window = driver();
    await runHhChatRequestsOnce(window);
    expect(window.send).toHaveBeenCalledTimes(1);
    expect(report).toHaveBeenCalledWith('r-1', 'done');
  });

  it('sends nothing that was not claimed', async () => {
    queued('r-1');
    claim.mockResolvedValue(null);
    const window = driver();
    await runHhChatRequestsOnce(window);
    expect(window.send).not.toHaveBeenCalled();
  });

  it.each(['refused', 'captcha', 'logged_out', 'unknown', 'error'])(
    'reports «%s» as failed, so the candidate decides about a retry',
    async (outcome) => {
      queued('r-1');
      claim.mockResolvedValue(task('r-1'));
      await runHhChatRequestsOnce(driver(outcome));
      expect(report).toHaveBeenCalledWith('r-1', 'failed');
    },
  );

  it('returns a request to the queue while the window is busy and stops', async () => {
    queued('r-1', 'r-2');
    claim.mockResolvedValue(task('r-1'));
    await runHhChatRequestsOnce(driver('busy'));
    expect(report).toHaveBeenCalledWith('r-1', 'busy');
    expect(claim).toHaveBeenCalledTimes(1);
  });

  it('does not send without a platform session', async () => {
    queued('r-1');
    claim.mockResolvedValue(task('r-1'));
    const window = driver('sent', false);
    await runHhChatRequestsOnce(window);
    expect(window.send).not.toHaveBeenCalled();
    expect(report).toHaveBeenCalledWith('r-1', 'failed');
  });

  it('leaves a window taken by a response or a sign-in alone', async () => {
    queued('r-1');
    claim.mockResolvedValue(task('r-1', 'open'));
    const window = driver('sent', true, false);
    await runHhChatRequestsOnce(window);
    expect(window.ready).not.toHaveBeenCalled();
    expect(window.open).not.toHaveBeenCalled();
    expect(report).toHaveBeenCalledWith('r-1', 'busy');
  });

  it('checks the chat after a send with no clear answer', async () => {
    queued('r-1');
    claim.mockResolvedValue(task('r-1'));
    const window = driver('unknown');
    await runHhChatRequestsOnce(window);
    expect(window.confirm).toHaveBeenCalled();
  });

  it('does not go on to the next reply after a refusal', async () => {
    queued('r-1', 'r-2');
    claim.mockResolvedValue(task('r-1'));
    const window = driver('captcha');
    await runHhChatRequestsOnce(window);
    expect(claim).toHaveBeenCalledTimes(1);
  });

  it('reads the chat the candidate asked to open', async () => {
    queued('r-1');
    claim.mockResolvedValue(task('r-1', 'open'));
    const window = driver();
    await runHhChatRequestsOnce(window);
    expect(window.open).toHaveBeenCalled();
    expect(window.send).not.toHaveBeenCalled();
  });

  it('writes the reason of each refusal to the diagnostics log, without any text', async () => {
    queued('r-1');
    claim.mockResolvedValue(task('r-1'));
    await runHhChatRequestsOnce(driver('captcha'));
    expect(diagnostic).toHaveBeenCalledWith('hh-chat-request', 'reply', 'captcha');
    expect(JSON.stringify(diagnostic.mock.calls)).not.toContain('В четверг');
  });

  it('logs a window that is not ready as the reason', async () => {
    queued('r-1');
    claim.mockResolvedValue(task('r-1'));
    await runHhChatRequestsOnce(driver('sent', false));
    expect(diagnostic).toHaveBeenCalledWith('hh-chat-request', 'reply', 'window_not_ready');
  });

  it('logs a step that threw, with a code-only detail', async () => {
    queued('r-1');
    claim.mockResolvedValue(task('r-1'));
    const window = driver();
    window.send = vi.fn(() => Promise.reject('hh_window: not loaded'));
    await runHhChatRequestsOnce(window);
    expect(diagnostic).toHaveBeenCalledWith(
      'hh-chat-request',
      'reply',
      'threw_hh_window__not_loaded',
    );
    expect(report).toHaveBeenCalledWith('r-1', 'failed');
  });
});
