// @vitest-environment jsdom
import { act, useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { mount, type Mounted } from '../kit/testDom';
import { MemoCard, MemoLink } from './PrepAside';

const screen = vi.hoisted(() => ({ narrow: true }));
vi.mock('../career/useNarrowScreen', () => ({ useNarrowScreen: () => screen.narrow }));
const toast = vi.hoisted(() => ({ show: vi.fn() }));
vi.mock('../kit', async (original) => ({
  ...(await original<typeof import('../kit')>()),
  useToast: () => toast,
}));

const memo = { title: 'Операционный директор, Северный Терминал', meta: [], sections: [] };

function Host() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <MemoLink memo={memo} open={open} onOpen={setOpen} />
      {open ? <MemoCard memo={memo} /> : null}
    </>
  );
}

let view: Mounted | null = null;
afterEach(() => view?.unmount());

it('на 390 памятка открывается карточкой и закрывается той же кнопкой, без окна', () => {
  view = mount(<Host />);
  const link = view.container.querySelector<HTMLButtonElement>('button.ib-link')!;
  act(() => link.click());
  expect(view.container.querySelector('.iv-memo h3')?.textContent).toBe('Памятка к интервью');
  expect(view.container.querySelector('.iv-memo')?.textContent).toContain(memo.title);
  expect(document.querySelector('dialog,[role=dialog]')).toBeNull();
  expect(link.getAttribute('aria-expanded')).toBe('true');
  act(() => link.click());
  expect(view.container.querySelector('.iv-memo')).toBeNull();
});

it.each([
  ['Памятка скопирована', () => Promise.resolve()],
  ['Не удалось скопировать', () => Promise.reject(new Error('denied'))],
])('на 390 «%s» — строка в карточке памятки, без общего тоста', async (line, writeText) => {
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  toast.show.mockClear();
  view = mount(<MemoCard memo={memo} />);
  const copy = view.container.querySelector<HTMLButtonElement>('.iv-memo .actions button')!;
  await act(async () => copy.click());
  expect(view.container.querySelector('.iv-memo [role=status]')?.textContent).toBe(line);
  expect(toast.show).not.toHaveBeenCalled();
});
