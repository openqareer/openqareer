// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { click, mount, type Mounted } from '../kit/testDom';
import { ConditionsForm } from './ConditionsForm';

// Ссылка кабинета живёт только внутри оболочки.
vi.mock('../kit', async (original) => ({
  ...(await original<typeof import('../kit')>()),
  Link: ({ to, children }: { to: string; children: string }) => <a href={to}>{children}</a>,
}));
vi.mock('./conditionFacets', () => ({ useConditionFacets: () => undefined }));

let view: Mounted | null = null;
afterEach(() => view?.unmount());

const VALUE = {
  geography: { selected: ['Москва'], isRelocationEnabled: false },
  salaryFrom: { amountRubles: 250_000, showWithoutSalary: true },
  format: { office: false, hybrid: true, remote: false },
  stopList: [],
};

function show(onSave = vi.fn(), onUndo = vi.fn(), undoFailed = false) {
  view = mount(
    <ConditionsForm
      value={VALUE}
      busy={false}
      failed={false}
      saved={false}
      undoFailed={undoFailed}
      onSave={onSave}
      onUndo={onUndo}
    />,
  );
  return view.container;
}

const button = (root: HTMLElement, text: string) =>
  [...root.querySelectorAll('button')].find((node) => node.textContent === text)!;

describe('ConditionsForm на 390', () => {
  it('три плитки «Где работать», форматы без «Удалённо» и стоп-лист строкой', () => {
    const root = show();
    const tiles = [...root.querySelectorAll('.cc-wt')].map((node) => node.textContent);
    expect(tiles).toEqual(['В России', 'Удалённо', 'За рубежом']);
    const formats = [...root.querySelectorAll('.cc-format .chip')].map((node) => node.textContent);
    expect(formats).toEqual(['В офисе', 'Гибрид']);
    expect(button(root, 'Стоп-лист').getAttribute('aria-expanded')).toBe('false');
  });

  it('«Повторить» после неудачной отмены повторяет отмену, а не сохраняет черновик', () => {
    const onSave = vi.fn();
    const onUndo = vi.fn();
    const root = show(onSave, onUndo, true);
    click(button(root, 'Повторить'));
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(onSave).not.toHaveBeenCalled();
  });

  it('плитка «Удалённо» попадает в сохраняемый формат', () => {
    const onSave = vi.fn();
    const root = show(onSave);
    click(button(root, 'Удалённо'));
    click(button(root, 'Сохранить условия'));
    expect(onSave.mock.calls[0]![0]).toMatchObject({
      geography: { selected: ['Москва'] },
      format: { office: false, hybrid: true, remote: true },
    });
  });
});
