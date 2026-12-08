import { apiFetch, readData } from '../coach/apiClient';

export type PaidTariffPlanId = 'basic' | 'pro' | 'max';
export type CandidateCheckoutStatus = 'pending' | 'processing' | 'paid' | 'failed';

export interface CandidateCheckout {
  readonly invoiceId: number;
  readonly planId: PaidTariffPlanId;
  readonly amountKopecks: number;
  readonly currency: 'RUB';
  readonly status: CandidateCheckoutStatus;
  readonly autoRenew: boolean;
  readonly paymentUrl: string | null;
  readonly createdAt: string;
}

export async function createCandidateCheckout(input: {
  readonly planId: PaidTariffPlanId;
  readonly autoRenew: boolean;
  readonly idempotencyKey: string;
}): Promise<CandidateCheckout> {
  const response = await apiFetch('/api/v1/candidate/billing/checkouts', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': input.idempotencyKey,
    },
    body: JSON.stringify({ planId: input.planId, autoRenew: input.autoRenew }),
  });
  return readData<CandidateCheckout>(response);
}

export async function getCandidateCheckout(invoiceId: number): Promise<CandidateCheckout> {
  return readData<CandidateCheckout>(
    await apiFetch(`/api/v1/candidate/billing/checkouts/${invoiceId}`),
  );
}
