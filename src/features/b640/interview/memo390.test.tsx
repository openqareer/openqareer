// @vitest-environment jsdom
import { act, useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { mount, type Mounted } from '../kit/testDom';
import { MemoCard, MemoLink } from './PrepAside';

const screen = vi.hoisted(() => ({ narrow: true }));
vi.mock('../career/useNarrowScreen', () => ({ useNarrowScreen: () => screen.narrow }));
vi.mock('../kit', async (original) => ({
  ...(await original<typeof import('../kit')>()),
  useToast: () => ({ show: vi.fn() }),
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
