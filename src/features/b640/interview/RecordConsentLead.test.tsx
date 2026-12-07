// @vitest-environment jsdom
import { act, useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mount, type Mounted } from '../kit/testDom';
import { NO_CONSENT, RecordConsentLead } from './RecordConsentLead';
import type { AppRecording } from './useAppRecording';

vi.mock('../shell/ShellContext', () => ({ useShell: () => ({ navigate: vi.fn() }) }));

const start = vi.fn(() => Promise.resolve());
const recording = { phase: 'ready', elapsedMs: 0, error: null, start } as unknown as AppRecording;

function Host() {
  const [consent, setConsent] = useState(NO_CONSENT);
  return (
    <RecordConsentLead
      responseId="r1"
      recording={recording}
      consent={consent}
      onConsent={setConsent}
    />
  );
}

let view: Mounted | null = null;
beforeEach(() => start.mockClear());
afterEach(() => view?.unmount());

const button = (name: string) =>
  Array.from(view!.container.querySelectorAll('button')).find(
    (node) => node.textContent?.trim() === name,
  )!;
const boxes = () => view!.container.querySelectorAll<HTMLInputElement>('input[type=checkbox]');
const click = async (node: HTMLElement) => {
  await act(async () => node.click());
};
const clipboard = (writeText: (text: string) => Promise<void>) =>
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });

it('две галочки: первая отмечена, вторая нет; есть фраза и путь к файлу', () => {
  view = mount(<Host />);
  expect(Array.from(boxes()).map((box) => box.checked)).toEqual([true, false]);
  expect(view.container.textContent).toContain('Записать интервью для разбора');
  expect(view.container.textContent).toContain('Собеседник предупреждён');
  expect(view.container.querySelector('blockquote')?.textContent).toContain(
    'Я записываю разговор для себя',
  );
  expect(view.container.querySelector('a')?.textContent).toBe('Загрузить файл');
});

it('без согласий запись не начинается, причина видна на месте', async () => {
  view = mount(<Host />);
  await click(button('Начать запись'));
  expect(start).not.toHaveBeenCalled();
  expect(view.container.textContent).toContain('Отметьте обе галочки, чтобы начать запись.');
});

it('с обеими галочками запись начинается, причина убрана', async () => {
  view = mount(<Host />);
  await click(button('Начать запись'));
  await click(boxes()[1]!);
  expect(view.container.textContent).not.toContain('Отметьте обе галочки');
  await click(button('Начать запись'));
  expect(start).toHaveBeenCalledTimes(1);
});

it('фраза копируется, результат виден', async () => {
  const writeText = vi.fn(() => Promise.resolve());
  clipboard(writeText);
  view = mount(<Host />);
  await click(button('Скопировать фразу'));
  expect(writeText).toHaveBeenCalledWith(
    'Я записываю разговор для себя, чтобы потом разобрать ответы',
  );
  expect(view.container.textContent).toContain('Фраза скопирована');
});

it('ошибка буфера видна на месте', async () => {
  clipboard(() => Promise.reject(new Error('denied')));
  view = mount(<Host />);
  await click(button('Скопировать фразу'));
  expect(view.container.textContent).toContain('Не удалось скопировать');
});
