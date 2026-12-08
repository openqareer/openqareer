import type { BillingInvoice } from './sqliteBillingRepository';

export interface ReceiptPeriod {
  readonly start: string;
  readonly end: string;
}

type PaidInvoice = Pick<
  BillingInvoice,
  'invoiceId' | 'paidAt' | 'renewalPeriodEnd' | 'recurringParentInvoiceId'
>;

export function addCalendarMonth(isoDate: string): string {
  const date = new Date(isoDate);
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + 1);
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, lastDay));
  return date.toISOString();
}

/**
 * Месяц, купленный каждым счётом. Период не хранится, но срок подписки пишет только оплата,
 * поэтому он восстанавливается по цепочке оплаченных счетов тем же правилом, что при оплате.
 */
export function receiptPeriods(invoices: readonly PaidInvoice[]): ReadonlyMap<number, ReceiptPeriod> {
  const periods = new Map<number, ReceiptPeriod>();
  const chain = invoices
    .flatMap((invoice) => (invoice.paidAt ? [{ ...invoice, paidAt: invoice.paidAt }] : []))
    .sort((a, b) => Date.parse(a.paidAt) - Date.parse(b.paidAt) || a.invoiceId - b.invoiceId);
  let paidUntil: string | null = null;
  for (const invoice of chain) {
    const from: string | null =
      invoice.recurringParentInvoiceId === null ? paidUntil : invoice.renewalPeriodEnd;
    const start: string = from && Date.parse(from) > Date.parse(invoice.paidAt) ? from : invoice.paidAt;
    paidUntil = addCalendarMonth(start);
    periods.set(invoice.invoiceId, { start, end: paidUntil });
  }
  return periods;
}
