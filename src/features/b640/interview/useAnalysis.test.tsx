// @vitest-environment jsdom
import { act, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount, type Mounted } from '../kit/testDom';
import type { DebriefData } from './data/debriefApi';
import { useAnalysis } from './useAnalysis';

const analyze = vi.hoisted(() => vi.fn());
vi.mock('./data/debriefApi', () => ({ analyzeDebrief: analyze }));

let view: Mounted | null = null;
afterEach(() => view?.unmount());

const dataWith = (employerFeedback: string | null) =>
  ({
    response: { id: 'r1' },
    debrief: { recording: { status: 'ready' }, analysis: { status: 'none' }, employerFeedback },
  }) as unknown as DebriefData;

describe('разбор после интервью', () => {
  it('разбор упал после сохранения отзыва: отзыв остаётся', async () => {
    let fail: (error: Error) => void = () => undefined;
    analyze.mockReturnValue(new Promise((_resolve, reject) => (fail = reject)));
    const replace = vi.fn();
    let show: (data: DebriefData) => void = () => undefined;
    function Probe() {
      const [data, setData] = useState(dataWith(null));
      show = setData;
      useAnalysis(data, replace);
      return null;
    }
    view = mount(<Probe />);
    act(() => show(dataWith('Перезвонят в среду')));
    await act(async () => fail(new Error('offline')));
    expect(replace).toHaveBeenLastCalledWith(
      expect.objectContaining({
        debrief: expect.objectContaining({
          employerFeedback: 'Перезвонят в среду',
          analysis: { status: 'failed' },
        }),
      }),
    );
  });
});
