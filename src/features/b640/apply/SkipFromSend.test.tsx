// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastHost } from '../kit';
import { click, mount, type Mounted } from '../kit/testDom';

const skips = vi.hoisted(() => ({ hideVacancy: vi.fn(), unhideVacancy: vi.fn() }));
const navigate = vi.hoisted(() => vi.fn());
vi.mock('../vacancies/skipApi', async (original) => ({
  ...(await original<typeof import('../vacancies/skipApi')>()),
  ...skips,
}));
vi.mock('../shell/ShellContext', () => ({ useShell: () => ({ path: '/', navigate }) }));

const { SkipFromSend } = await import('./SkipFromSend');

let view: Mounted | null = null;
const button = (label: string) =>
  [...document.querySelectorAll('button')].find((item) => item.textContent === label) ?? null;
const settle = () => act(async () => undefined);

beforeEach(() => {
  vi.resetAllMocks();
  skips.hideVacancy.mockResolvedValue(undefined);
  skips.unhideVacancy.mockResolvedValue(undefined);
  view = mount(
    <>
      <SkipFromSend vacancyId="cluster-1" />
      <ToastHost />
    </>,
  );
});
afterEach(() => {
  view?.unmount();
  view = null;
});

describe('«Не откликаюсь» на веб-отправке (g06z)', () => {
  it('без причины ничего не скрывает; с причиной — скрывает, уводит в «Отклики», отменяется', async () => {
    click(button('Не откликаюсь'));
    expect(skips.hideVacancy).not.toHaveBeenCalled();
    click(button('Скрыть'));
    await settle();
    expect(skips.hideVacancy).toHaveBeenCalledWith('cluster-1', 'role-family');
    expect(navigate).toHaveBeenCalledWith('/app/responses');
    click(button('Вернуть'));
    await settle();
    expect(skips.unhideVacancy).toHaveBeenCalledWith('cluster-1');
  });

  it('скрытие не получилось: остаётся на месте и говорит об этом', async () => {
    skips.hideVacancy.mockRejectedValue(new Error('offline'));
    click(button('Не откликаюсь'));
    click(button('Скрыть'));
    await settle();
    expect(navigate).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain('Не удалось скрыть вакансию');
  });
});
