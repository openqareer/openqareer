// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount, type Mounted } from '../kit/testDom';
import { ConditionsForm } from './ConditionsForm';

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock('../../coach/apiClient', async (original) => ({
  ...(await original<typeof import('../../coach/apiClient')>()),
  apiFetch,
}));
vi.mock('../kit', async (original) => ({
  ...(await original<typeof import('../kit')>()),
  Link: ({ to, children }: { to: string; children: string }) => <a href={to}>{children}</a>,
}));

let view: Mounted | null = null;
afterEach(() => {
  view?.unmount();
  apiFetch.mockReset();
});

const VALUE = {
  geography: { selected: ['Москва'], isRelocationEnabled: false },
  salaryFrom: { amountRubles: 250_000, showWithoutSalary: true },
  format: { office: false, hybrid: true, remote: false },
  stopList: [],
};

async function show(response: Response, onSave = vi.fn(), value: typeof VALUE = VALUE) {
  apiFetch.mockResolvedValue(response);
  view = mount(
    <ConditionsForm
      value={value}
      busy={false}
      failed={false}
      saved={false}
      undoFailed={false}
      onSave={onSave}
      onUndo={vi.fn()}
    />,
  );
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
  return view.container;
}

const chips = (root: HTMLElement, group: string) =>
  [...root.querySelectorAll(`[role="group"][aria-label="${group}"] .chip:not(.is-add)`)].map(
    (node) => node.textContent,
  );

describe('Условия поиска: числа мест', () => {
  it('один запрос на экран, числа и на невыбранных чипах', async () => {
    const root = await show(
      Response.json({
        data: {
          remote: 4,
          remoteFrom: { ru: 3, any: 1 },
          places: [
            { location: 'Москва', region: 'ru', count: 8 },
            { location: 'Казань', region: 'ru', count: 2 },
            { location: 'Белград, Сербия', count: 5 },
          ],
        },
      }),
    );

    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(apiFetch.mock.calls[0]![0]).toBe('/api/v1/candidate/condition-place-counts');
    expect(chips(root, 'Города')).toEqual(['Москва8', 'Казань2']);
    expect(chips(root, 'Страны')).toEqual(['Сербия5']);
  });

  it('сбой запроса — чипы без чисел, экран работает', async () => {
    const root = await show(new Response('{}', { status: 503 }));

    expect(chips(root, 'Города')).toEqual(['Москва']);
    expect(root.querySelectorAll('.cc-wt')).toHaveLength(3);
  });

  it('сервер не смог посчитать — чипы без чисел', async () => {
    const root = await show(Response.json({ data: null }));

    expect(chips(root, 'Города')).toEqual(['Москва']);
  });
});

const relocationChip = (root: HTMLElement) =>
  root.querySelector<HTMLButtonElement>('.chip.is-prop')!;

describe('Условия поиска: чип про переезд', () => {
  it('стоит под «Странами» перед странами, с числом из того же запроса', async () => {
    const root = await show(
      Response.json({
        data: { relocationHelp: 16, places: [{ location: 'Белград, Сербия', count: 5 }] },
      }),
    );
    const chip = relocationChip(root);

    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(chip.textContent).toBe('Только где помогают с переездом16');
    expect(chip.getAttribute('aria-pressed')).toBe('false');
    const row = chip.parentElement!;
    expect(row.previousElementSibling?.textContent).toBe('Страны');
    expect(row.nextElementSibling?.getAttribute('aria-label')).toBe('Страны');
    expect(chips(root, 'Страны')).toEqual(['Сербия5']);
  });

  it('без подсчёта нет и числа', async () => {
    const root = await show(Response.json({ data: null }));

    expect(relocationChip(root).textContent).toBe('Только где помогают с переездом');
  });

  it('выбор уходит в сохранение и снимается', async () => {
    const onSave = vi.fn();
    const root = await show(Response.json({ data: null }), onSave);
    const submit = () =>
      act(async () => root.querySelector<HTMLButtonElement>('.cc-save')!.click());

    await act(async () => relocationChip(root).click());
    await submit();
    await act(async () => relocationChip(root).click());
    await submit();

    expect(onSave.mock.calls.map(([next]) => next.geography.relocationHelpOnly)).toEqual([
      true,
      false,
    ]);
  });
});
