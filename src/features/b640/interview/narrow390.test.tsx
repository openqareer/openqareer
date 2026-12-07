// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount, type Mounted } from '../kit/testDom';
import { Agreements, NextPrep } from './DebriefAside';
import { ShareLine } from './DebriefQuestions';
import { VoicesBlock } from './UploadVoices';
import type { DebriefData } from './data/debriefApi';
import { WhenForm } from './WhenForm';
import { PracticeTask } from './PracticeTask';
import { QuestionHead } from './MockQuestion';

const narrow = vi.hoisted(() => ({ value: true }));
vi.mock('../career/useNarrowScreen', () => ({ useNarrowScreen: () => narrow.value }));
vi.mock('../shell/ShellContext', () => ({ useShell: () => ({ navigate: () => undefined }) }));

let view: Mounted | null = null;
afterEach(() => {
  view?.unmount();
  narrow.value = true;
});

const data = {
  response: { id: 'r1' },
  debrief: {
    interviewerName: null,
    voices: {
      status: 'ready',
      candidate: null,
      items: [
        { sharePercent: 58, quote: 'Запуск занял четыре месяца' },
        { sharePercent: 42, quote: 'Вилку мы видим такую' },
      ],
    },
  },
} as unknown as DebriefData;

describe('«Интервью» на 390', () => {
  it('голоса: без своей карточки, имя и «К разбору» видны до ответа, одна карточка', () => {
    view = mount(<VoicesBlock data={data} />);
    const { container } = view;
    expect(container.querySelector('section')).toBeNull();
    expect(container.textContent).toContain('Голос 1: это вы?');
    expect(container.textContent).toContain('Голос 2: интервьюер');
    expect(container.querySelector('input')).not.toBeNull();
    expect(container.querySelector('a')?.textContent).toBe('К разбору');
  });

  it('голоса на широком экране прежние: своя карточка, поле имени после ответа', () => {
    narrow.value = false;
    view = mount(<VoicesBlock data={data} />);
    expect(view.container.querySelector('section h3')?.textContent).toBe('Чей голос');
    expect(view.container.querySelectorAll('.chip')).toHaveLength(2);
    expect(view.container.querySelector('input')).toBeNull();
  });

  it('темп подписан «слов в минуту»', () => {
    view = mount(
      <ShareLine
        metrics={
          { candidateSharePercent: 58, wordsPerMinute: 135, longPauses: 3, durationMs: 1 } as never
        }
      />,
    );
    expect(view.container.textContent).toContain('слов в минуту');
  });

  it('«К следующей встрече» — заголовок и ссылка, без «Из записи»', () => {
    view = mount(
      <>
        <Agreements responseId="r1" items={[{ atMs: 0, text: 'Созвон' } as never]} />
        <NextPrep responseId="r1" items={['Цифры по команде']} />
      </>,
    );
    expect(view.container.textContent).not.toContain('Из записи');
    expect(view.container.querySelector('#db-next')?.textContent).toBe('К следующей встрече');
    expect(view.container.querySelector('a.btn')?.className).toBe('btn is-quiet');
  });

  it('договорённости: заголовок макета на 390, на широком прежний', () => {
    const items = [{ atMs: 0, text: 'Созвон' } as never];
    view = mount(<Agreements responseId="r1" items={items} />);
    expect(view.container.querySelector('#db-facts')?.textContent).toBe('О чём договорились');
    view.unmount();
    narrow.value = false;
    view = mount(<Agreements responseId="r1" items={items} />);
    expect(view.container.querySelector('#db-facts')?.textContent).toBe('Что договорились');
  });

  it('подсказка формата на 390 короткая и помещается в поле', () => {
    view = mount(<WhenForm responseId="r1" onCreated={() => undefined} />);
    expect(view.container.querySelector('#iw-format')?.getAttribute('placeholder')).toBe(
      'Например, видеозвонок',
    );
  });

  it('тренировка: время на ответ стоит над названием задачи', () => {
    view = mount(
      <PracticeTask
        task={{ title: 'Склады', timeLimitMinutes: 45, basis: 'vacancy', prompt: 'Три площадки.' } as never}
        subtitle=""
        mode="text"
        voice={false}
        quota={null}
        busy={false}
        running
        action={null}
        onMode={() => undefined}
        onStart={() => undefined}
      />,
    );
    expect(view.container.querySelector('section > :first-child')?.className).toBe('sd-time');
    expect(view.container.querySelectorAll('.sd-time')).toHaveLength(1);
  });
});

describe('«Интервью» на 390: расхождения состояний', () => {
  const questionHead = () =>
    mount(
      <QuestionHead
        company="Арка Холдинг"
        index={1}
        total={6}
        prompt="Как вы вели проекты"
      />,
    );

  it('пробное: над вопросом только «Вопрос N из M», без значка', () => {
    view = questionHead();
    const eyebrow = view.container.querySelector('.eyebrow')!;
    expect(eyebrow.textContent).toBe('Вопрос 2 из 6');
    expect(eyebrow.querySelector('svg')).toBeNull();
  });

  it('пробное на широком экране прежнее: значок и компания', () => {
    narrow.value = false;
    view = questionHead();
    const eyebrow = view.container.querySelector('.eyebrow')!;
    expect(eyebrow.textContent).toBe('Пробное интервью · Арка Холдинг · вопрос 2 из 6');
    expect(eyebrow.querySelector('svg')).not.toBeNull();
  });

  const task = () =>
    mount(
      <PracticeTask
        task={{ title: 'Задача', points: ['Пункт'], timeLimitMinutes: 45 } as never}
        subtitle="Арка Холдинг, Руководитель · интервью 12 ноября"
        mode="text"
        voice={false}
        quota={null}
        busy={false}
        running={false}
        action={null}
        onMode={() => undefined}
        onStart={() => undefined}
      />,
    );

  it('тренировка: строки «компания, роль · интервью» нет — она в шапке контекста', () => {
    view = task();
    expect(view.container.querySelector('.lead-sub')).toBeNull();
  });

  it('тренировка на широком экране: строка на месте', () => {
    narrow.value = false;
    view = task();
    expect(view.container.querySelector('.lead-sub')?.textContent).toContain('Арка Холдинг');
  });

  const facts = () =>
    mount(<Agreements responseId="r1" items={[{ atMs: 9000, text: 'Созвон' } as never]} />);

  it('договорённости: «Верно, в отклик» без значков, время под строкой остаётся ссылкой', () => {
    view = facts();
    const fact = view.container.querySelector('.ir-fact')!;
    expect(fact.querySelector('button')?.textContent).toBe('Верно, в отклик');
    expect(fact.querySelectorAll('svg')).toHaveLength(0);
    expect(fact.querySelector('.row-title')?.textContent).toBe('Созвон');
    expect(fact.querySelector('.row-title + a.ir-ts')?.getAttribute('href')).toBe('#t-9');
  });

  it('договорённости на широком экране прежние', () => {
    narrow.value = false;
    view = facts();
    const fact = view.container.querySelector('.ir-fact')!;
    expect(fact.querySelector('button')?.textContent).toBe('Верно — в отклик');
    expect(fact.querySelectorAll('svg')).toHaveLength(2);
    expect(fact.querySelector('.row-title a.ir-ts')).not.toBeNull();
  });
});
