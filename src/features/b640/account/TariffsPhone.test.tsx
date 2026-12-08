// @vitest-environment jsdom
import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import type { CandidateBillingSummary } from '../../shell/candidateBillingApi';
import { compareColumns, includedEverywhere } from './tariffCompare';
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
  it('на Free закреплена кнопка следующего тарифа, старшие — строками', async () => {
    const host = await render({ currentPlan: 'free' });
    expect(host.querySelector('.act-dock a')?.getAttribute('href')).toBe('/app/account/billing?pay=basic');
    expect([...host.querySelectorAll('.tfm-list a')].map((a) => a.getAttribute('href'))).toEqual([
      '/app/account/billing?pay=pro',
      '/app/account/billing?pay=max',
    ]);
    expect(host.querySelector('thead th.is-cur em')?.textContent).toBe('ваш');
    expect(host.querySelector('.renew')).toBeNull();
    expect(host.querySelector('.tfm-price small')?.textContent).toBe('в час');
  });

  it('цена берётся из ответа сервера', async () => {
    const plans = [{ id: 'basic', amountKopecks: 123_000 }] as unknown as CandidateBillingSummary['plans'];
    const host = await render({ currentPlan: 'free', plans });
    expect(host.querySelectorAll('thead th small')[1]?.textContent?.replace(/\s/gu, ' ')).toBe('1 230 ₽');
  });

  it('на старшем тарифе покупать нечего', async () => {
    const host = await render({ currentPlan: 'max' });
    expect(host.querySelector('.act-dock')).toBeNull();
    expect(host.querySelector('.tfm-list')).toBeNull();
  });
});

describe('сравнение тарифов на 390 берёт состав из сетки лендинга', () => {
  it('строки таблицы по тарифам', () => {
    expect(compareColumns().map((row) => [row.label, ...row.values])).toEqual([
      ['Роли', '1', '3', 'все', 'все'],
      ['Отклики', '2', '30', '150', 'без лимита'],
      ['Автоотклики', 'нет', 'нет', 'нет', 'скоро'],
      ['Консультант, диалоги', '3', '10', '40', 'без лимита'],
      ['Пробные интервью', 'нет', '3', '15', 'без лимита'],
      ['Ведение LinkedIn', 'нет', 'нет', 'нет', 'есть'],
    ]);
  });

  it('«входит в любой тариф» — только то, что открыто всем четырём', () => {
    const included = includedEverywhere();
    expect(included).toContain('Конструктор резюме');
    expect(included).not.toContain('Вопросы к собеседованиям');
    expect(included).not.toContain('Адаптация на новом месте');
  });
});
