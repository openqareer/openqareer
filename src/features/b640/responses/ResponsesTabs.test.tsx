// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount, type Mounted } from '../kit/testDom';
import { ResponsesTabs } from './ResponsesTabs';

vi.mock('../shell/useResponsesTabCounts', async (original) => ({
  ...(await original<typeof import('../shell/useResponsesTabCounts')>()),
  useResponsesTabCounts: () => ({ o01: 14, o06: 1 }),
}));
vi.mock('../shell/ShellContext', () => ({
  useShell: () => ({ navigate: () => undefined }),
}));

let view: Mounted | null = null;
afterEach(() => view?.unmount());

describe('B839: вкладки над раскрытым откликом на 390', () => {
  it('три вкладки раздела с числами, текущая — «Отклики»', () => {
    view = mount(<ResponsesTabs />);
    const links = [...view.container.querySelectorAll('a')];
    expect(links.map((link) => link.textContent)).toEqual(['Отклики14', 'Интервью', 'Офферы1']);
    expect(view.container.querySelector('[aria-current="page"]')?.textContent).toBe('Отклики14');
  });
});
