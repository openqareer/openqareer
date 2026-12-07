// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, type Mounted } from '../kit/testDom';
import { RecordScreen } from './RecordScreen';

const narrow = vi.hoisted(() => ({ value: false }));
const start = vi.hoisted(() => vi.fn(() => Promise.resolve()));

vi.mock('../career/useNarrowScreen', () => ({ useNarrowScreen: () => narrow.value }));
vi.mock('../shell/ShellContext', () => ({ useShell: () => ({ navigate: vi.fn() }) }));
vi.mock('../responses/data/useAsync', () => ({
  useAsync: () => ({
    state: {
      status: 'ready',
      data: { response: { id: 'r1', vacancy: null }, debrief: null },
      error: '',
    },
  }),
}));
vi.mock('./RecordSteps', () => ({ RecordSteps: () => null, SourceHead: () => null }));
vi.mock('./useAppRecording', () => ({
  useAppRecording: () => ({ phase: 'ready', elapsedMs: 0, error: null, start }),
}));

let view: Mounted | null = null;
beforeEach(() => start.mockClear());
afterEach(() => view?.unmount());

const startButtons = () =>
  Array.from(view!.container.querySelectorAll('button')).filter(
    (node) => node.textContent?.trim() === 'Начать запись',
  );
const boxes = () => view!.container.querySelectorAll<HTMLInputElement>('input[type=checkbox]');
const click = async (node: HTMLElement) => {
  await act(async () => node.click());
};

describe.each([
  ['390', true],
  ['1440', false],
])('согласие перед записью, ширина %s', (_width, isNarrow) => {
  beforeEach(() => {
    narrow.value = isNarrow;
  });

  it('без обеих галочек запись не стартует', async () => {
    view = mount(<RecordScreen responseId="r1" />);
    expect(startButtons()).toHaveLength(1);
    expect(boxes()).toHaveLength(2);
    await click(startButtons()[0]!);
    await click(boxes()[0]!);
    await click(boxes()[1]!);
    await click(startButtons()[0]!);
    expect(start).not.toHaveBeenCalled();
  });

  it('с обеими галочками стартует один раз', async () => {
    view = mount(<RecordScreen responseId="r1" />);
    await click(boxes()[1]!);
    await click(startButtons()[0]!);
    expect(start).toHaveBeenCalledTimes(1);
  });
});
