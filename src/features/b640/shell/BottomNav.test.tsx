// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { click, mount, type Mounted } from '../kit/testDom';
import { BottomNav } from './BottomNav';
import { ShellProvider } from './ShellContext';

const shell = {
  session: { username: 'f.test' },
  path: '/app',
  search: '',
  match: null,
  consultantRoute: null,
  navigate: vi.fn(),
  signOut: async () => undefined,
  theme: 'light' as const,
  setTheme: () => undefined,
} as unknown as Parameters<typeof ShellProvider>[0]['value'];

let view: Mounted | null = null;
afterEach(() => {
  view?.unmount();
  view = null;
});

function render(active: 'today' | 'career'): HTMLElement {
  view = mount(
    <ShellProvider value={shell}>
      <BottomNav active={active} bellCount={0} initial="А" />
    </ShellProvider>,
  );
  return view.container;
}

/** Подписи вкладок, которые нижнее меню показывает выбранными. */
function lit(root: HTMLElement): string[] {
  return Array.from(
    root.querySelectorAll('.bottomnav > [aria-current="page"], .bottomnav > [aria-expanded="true"]'),
  ).map((item) => item.textContent ?? '');
}

describe('BottomNav: подсвечена одна вкладка (B834)', () => {
  it('при открытом меню «Ещё» подсвечена только «Ещё», после закрытия — текущая', () => {
    const root = render('today');
    const more = root.querySelector<HTMLButtonElement>('.more-btn');
    expect(lit(root)).toEqual(['Сегодня']);
    click(more);
    expect(lit(root)).toEqual(['Ещё']);
    click(more);
    expect(lit(root)).toEqual(['Сегодня']);
  });

  it('раздел из «Ещё» при закрытом меню подсвечивает «Ещё»', () => {
    expect(lit(render('career'))).toEqual(['Ещё']);
  });
});
