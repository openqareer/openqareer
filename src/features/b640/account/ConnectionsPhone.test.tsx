// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { ConnectionsIndex } from './ConnectionsPhone';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const base = { available: true, capabilities: [], importsCareerHistory: true };

describe('g34: список подключений на телефоне', () => {
  it('состояния строк; «Подключить» у hh.ru просит сразу открыть вход', () => {
    const onOpen = vi.fn();
    const host = document.createElement('div');
    const root = createRoot(host);
    act(() =>
      root.render(
        <ConnectionsIndex
          title="Подключено 1 из 3"
          emailVerified
          platforms={[
            { ...base, platform: 'hh' as const, status: 'disconnected' as const },
            { ...base, platform: 'linkedin' as const, status: 'disconnected' as const },
          ]}
          hhExpired={false}
          telegram={null}
          onOpen={onOpen}
        />,
      ),
    );
    const rows = [...host.querySelectorAll<HTMLButtonElement>('button.cnx-row')];
    expect(rows.map((row) => row.querySelector('.cnx-v')?.textContent)).toEqual([
      'подтверждена',
      'Подключить',
      'не подключено',
    ]);
    act(() => rows[1]!.click());
    act(() => rows[2]!.click());
    expect(onOpen.mock.calls).toEqual([[true], [false]]);
    act(() => root.unmount());
  });
});
