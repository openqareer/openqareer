// @vitest-environment jsdom
import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import type { CandidateBillingSummary } from '../../shell/candidateBillingApi';
import { TariffsPhone } from './TariffsPhone';

vi.mock('../../shell/planRequestApi', () => ({
  createPlanRequest: vi.fn(),
  listPlanRequests: vi.fn().mockResolvedValue([]),
}));

// Ссылке кабинета нужен корень `.b640`; здесь достаточно обычной.
vi.mock('../shell/Link', () => ({
  Link: ({ to, children, ...rest }: { to: string; children: ReactNode }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);

async function render(summary: Partial<CandidateBillingSummary>) {
  const host = document.createElement('div');
  const root = createRoot(host);
  const full = { plans: [], subscription: null, ...summary } as unknown as CandidateBillingSummary;
  await act(async () => root.render(<TariffsPhone summary={full} />));
  return host;
}

describe('t01 на 390', () => {
  it('на Free открыт Standard, кнопка закреплена, «Ваш тариф» на вкладке Free', async () => {
    const host = await render({ currentPlan: 'free' });
    expect(host.querySelector('[role=tab][aria-selected=true]')?.textContent).toBe('Standard');
    expect(host.querySelector('.act-dock a')?.getAttribute('href')).toBe(
      '/app/account/billing?pay=basic',
    );
    expect(host.querySelector('.tfm-now')?.textContent).toBe('Сейчас у вас Free');
    expect(host.querySelector('.renew')).toBeNull();
    expect(host.querySelector('.tfm-rate')?.textContent?.replace(/\s/gu, ' ')).toBe(
      '5 000 ₽ в час',
    );
  });

  it('вкладка Max переключает состав и кнопку', async () => {
    const host = await render({ currentPlan: 'free' });
    const max = [...host.querySelectorAll<HTMLElement>('[role=tab]')].find(
      (tab) => tab.textContent === 'Max',
    );
    await act(async () => max?.click());
    expect(host.querySelector('.act-dock a')?.getAttribute('href')).toBe(
      '/app/account/billing?pay=max',
    );
    expect(host.querySelector('.tfm-grp')?.textContent).toContain('без ограничений');
  });

  it('на текущем платном тарифе — «Ваш тариф», вкладка ниже без кнопки', async () => {
    const host = await render({ currentPlan: 'basic' });
    const standard = [...host.querySelectorAll<HTMLElement>('[role=tab]')].find(
      (tab) => tab.textContent === 'Standard',
    );
    await act(async () => standard?.click());
    expect(host.querySelector('.tfm-tag')?.textContent).toBe('Ваш тариф');
    expect(host.querySelector('.act-dock')).toBeNull();
  });

  it('цена берётся из ответа сервера', async () => {
    const plans = [
      { id: 'basic', amountKopecks: 123_000 },
    ] as unknown as CandidateBillingSummary['plans'];
    const host = await render({ currentPlan: 'free', plans });
    expect(host.querySelector('.tfm-price')?.textContent?.replace(/\s/gu, ' ')).toContain(
      '1 230 ₽',
    );
  });

  it('на старшем тарифе покупать нечего', async () => {
    const host = await render({ currentPlan: 'max' });
    expect(host.querySelector('.act-dock')).toBeNull();
  });
});
