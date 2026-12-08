import { describe, expect, it } from 'vitest';
import { receiptPeriods } from './receiptPeriods';

const paid = (invoiceId: number, paidAt: string, renewalPeriodEnd: string | null = null) => ({
  invoiceId,
  paidAt,
  renewalPeriodEnd,
  recurringParentInvoiceId: renewalPeriodEnd ? 1 : null,
});

describe('receiptPeriods', () => {
  it('первая оплата покупает календарный месяц с даты оплаты', () => {
    expect(receiptPeriods([paid(1, '2026-01-31T09:00:00.000Z')]).get(1)).toEqual({
      start: '2026-01-31T09:00:00.000Z',
      end: '2026-02-28T09:00:00.000Z',
    });
  });

  it('оплата до конца оплаченного срока начинается с его конца', () => {
    const periods = receiptPeriods([
      paid(2, '2026-11-20T09:00:00.000Z'),
      paid(1, '2026-11-01T09:00:00.000Z'),
    ]);
    expect(periods.get(2)).toEqual({
      start: '2026-12-01T09:00:00.000Z',
      end: '2027-01-01T09:00:00.000Z',
    });
  });

  it('оплата после перерыва начинается с даты оплаты', () => {
    const periods = receiptPeriods([
      paid(1, '2026-09-01T09:00:00.000Z'),
      paid(2, '2026-11-15T09:00:00.000Z'),
    ]);
    expect(periods.get(2)?.start).toBe('2026-11-15T09:00:00.000Z');
  });

  it('автопродление берёт конец продлеваемого срока из счёта', () => {
    const periods = receiptPeriods([
      paid(1, '2026-11-01T09:00:00.000Z'),
      paid(2, '2026-11-30T09:00:00.000Z', '2026-12-01T09:00:00.000Z'),
    ]);
    expect(periods.get(2)?.start).toBe('2026-12-01T09:00:00.000Z');
  });
});
