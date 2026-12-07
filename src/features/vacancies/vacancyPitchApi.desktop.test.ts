import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LETTER_DEADLINE_MS } from './letterDeadline';
import { requestVacancyPitch } from './vacancyPitchApi';

const invoke = vi.hoisted(() => vi.fn());
vi.mock('@tauri-apps/api/core', () => ({ invoke }));
vi.mock('../connections/connectorSession', () => ({ logConnectorDiagnostic: vi.fn() }));

describe('письмо в приложении: срок нативного запроса (B847)', () => {
  beforeEach(() => {
    vi.stubGlobal('window', {
      __TAURI_INTERNALS__: {},
      location: { origin: 'tauri://localhost' },
      localStorage: { getItem: () => 'synthetic-session', setItem: vi.fn(), removeItem: vi.fn() },
    });
    invoke.mockReset();
    invoke.mockResolvedValue({ status: 200, ok: true, headers: {}, body: '{"data":{}}' });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('нативный клиент ждёт письмо столько же, сколько экран', async () => {
    await requestVacancyPitch('vacancy-1');
    expect(invoke).toHaveBeenCalledWith('desktop_native_fetch', {
      request: expect.objectContaining({ timeout_ms: LETTER_DEADLINE_MS }),
    });
  });
});
