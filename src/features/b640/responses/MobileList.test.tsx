// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { mount, type Mounted } from '../kit/testDom';
import { ShellProvider } from '../shell/ShellContext';
import { Numbers, Sources } from './FunnelStrip';
import { EmptyResponsesMobile } from './MobileList';
import { funnelSummary } from './model/responseList';
import { buildResponseRow } from './model/responseRow';
import { application } from './model/testApplication';
import { SortMenu } from './SortMenu';

let view: Mounted | null = null;

afterEach(() => {
  view?.unmount();
  view = null;
});

const SHELL = { path: '/app/responses', search: '', navigate: () => undefined } as never;

async function render(node: React.ReactNode): Promise<HTMLElement> {
  await act(async () => {
    view = mount(<ShellProvider value={SHELL}>{node}</ShellProvider>);
  });
  return document.body;
}

const SENT = application();
const SUMMARY = funnelSummary([{ application: SENT, row: buildResponseRow(SENT) }]);

describe('B839: «Отклики» на 390 по макету g20', () => {
  it('кнопка сортировки несёт слово «Сортировка» и значок', async () => {
    const body = await render(
      <SortMenu sort={{ key: 'next', direction: 'asc' }} onPick={() => undefined} />,
    );
    const button = body.querySelector('.ot-sortbtn')!;
    expect(button.textContent).toBe('Сортировка');
    expect(button.querySelector('svg')).not.toBeNull();
  });

  it('«По площадкам» под списком — строка со значком, над списком — без него', async () => {
    const body = await render(<Sources summary={SUMMARY} icon />);
    expect(body.querySelector('summary svg')).not.toBeNull();
    expect(body.querySelector('summary')?.textContent).toBe('По площадкам');
    view?.unmount();
    const plain = await render(<Sources summary={SUMMARY} />);
    expect(plain.querySelector('summary svg')).toBeNull();
  });

  it('выделяются только ненулевые числа', async () => {
    const body = await render(<Numbers summary={SUMMARY} />);
    const marked = [...body.querySelectorAll('.rw-fn-n > div.is-on dt')].map(
      (el) => el.textContent,
    );
    expect(marked).toEqual(['Отправлено']);
  });

  it('откликов нет: заголовок и ручное добавление без поясняющей строки', async () => {
    const body = await render(<EmptyResponsesMobile nodeCode="o01" />);
    expect(body.querySelector('h2')?.textContent).toBe('Откликов пока нет');
    expect(body.textContent).toContain('Добавить отклик вручную');
    expect(body.querySelector('.ot-m-card p')).toBeNull();
  });
});
