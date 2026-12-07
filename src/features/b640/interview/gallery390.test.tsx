// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount, type Mounted } from '../kit/testDom';
import type { VoiceInput } from '../voice/useVoiceInput';
import { LoadingState } from './LoadingState';
import { MockAnswerField } from './MockAnswerField';

const narrow = vi.hoisted(() => ({ value: true }));
vi.mock('../career/useNarrowScreen', () => ({ useNarrowScreen: () => narrow.value }));

let view: Mounted | null = null;
afterEach(() => {
  view?.unmount();
  narrow.value = true;
});

const field = (failure: VoiceInput['failure']) => {
  const dictation = {
    supported: true,
    recording: false,
    settling: false,
    failure,
    start: () => undefined,
    stop: () => undefined,
  } as unknown as VoiceInput;
  view = mount(
    <MockAnswerField
      text=""
      readOnly={false}
      empty={false}
      dictation={dictation}
      onChange={() => undefined}
    />,
  );
  return view.container.textContent ?? '';
};

describe('карточки галереи g24 на 390', () => {
  it('загрузка: подпись и три полосы, на широком — одна строка', () => {
    view = mount(<LoadingState card text="Готовим вопросы…" />);
    expect(view.container.querySelectorAll('.iv-skel i')).toHaveLength(3);
    view.unmount();
    narrow.value = false;
    view = mount(<LoadingState card text="Готовим вопросы…" />);
    expect(view.container.querySelector('.iv-skel')).toBeNull();
    expect(view.container.querySelector('.ls-state')?.textContent).toBe('Готовим вопросы…');
  });

  it.each([
    ['mic', 'Нет доступа к микрофону. Разрешите его в настройках или ответьте текстом.'],
    ['speech', 'Не расслышали. Скажите ещё раз или ответьте текстом.'],
  ] as const)('диктовка не вышла (%s): строка словами макета', (failure, line) => {
    expect(field(failure)).toContain(line);
  });
});
