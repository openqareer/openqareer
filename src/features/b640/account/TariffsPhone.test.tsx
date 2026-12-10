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
  const heads = (host: HTMLElement) =>
    [...host.querySelectorAll('.tfm-cmp thead th')].map((th) => th.querySelector('b')?.textContent);

  it('таблица из четырёх тарифов, «ваш» у Free, кнопка закреплена у Standard', async () => {
    const host = await render({ currentPlan: 'free' });
    expect(heads(host)).toEqual(['Free', 'Standard', 'Pro', 'Max']);
    expect(host.querySelector('.tfm-cmp thead th.cur em')?.textContent).toBe('ваш');
    expect(host.querySelectorAll('.tfm-cmp tbody tr')).toHaveLength(5);
    expect(host.querySelector('.tfm-cmp tbody tr:first-child')?.textContent).toBe(
      'Отклики2 в месяц30 в месяц150 в месяцбез лимита',
    );
    expect(host.querySelector('.act-dock a')?.textContent).toBe('Перейти на Standard');
    expect(host.querySelector('.act-dock a')?.getAttribute('href')).toBe(
      '/app/account/billing?pay=basic',
    );
    expect(host.querySelector('.renew')).toBeNull();
    expect(host.querySelector('.tfm-rate')?.textContent?.replace(/\s/gu, ' ')).toBe(
      '5 000 ₽ в час',
    );
    expect(host.querySelector('.tfm-all')?.textContent).toContain('Входит в любой тариф');
  });

  it('остальные платные тарифы — строками «Перейти на …» с ценой', async () => {
    const host = await render({ currentPlan: 'free' });
    const rows = [...host.querySelectorAll('.tfm-others a')];
    expect(rows.map((a) => a.querySelector('b')?.textContent)).toEqual([
      'Перейти на Pro',
      'Перейти на Max',
    ]);
    expect(rows[1].getAttribute('href')).toBe('/app/account/billing?pay=max');
  });

  it('на платном тарифе «ваш» переезжает, кнопка — у следующего', async () => {
    const host = await render({ currentPlan: 'basic' });
    expect(host.querySelector('.tfm-cmp thead th.cur b')?.textContent).toBe('Standard');
    expect(host.querySelector('.act-dock a')?.textContent).toBe('Перейти на Pro');
  });

  it('цена берётся из ответа сервера', async () => {
    const plans = [
      { id: 'basic', amountKopecks: 123_000 },
    ] as unknown as CandidateBillingSummary['plans'];
    const host = await render({ currentPlan: 'free', plans });
    expect(
      host.querySelectorAll('.tfm-cmp thead th small')[1]?.textContent?.replace(/\s/gu, ' '),
    ).toBe('1 230 ₽');
  });

  it('на старшем тарифе покупать нечего', async () => {
    const host = await render({ currentPlan: 'max' });
    expect(host.querySelector('.act-dock')).toBeNull();
    expect(host.querySelector('.tfm-others')).toBeNull();
  });
});
