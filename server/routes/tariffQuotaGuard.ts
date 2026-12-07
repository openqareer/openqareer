import type { FastifyReply, FastifyRequest } from 'fastify';
import { FEATURE_PLAN_NAMES, TARIFF_FEATURES, featureLockedMessage } from '../billing/tariffFeatures';
import { quotaExhaustedMessage, type QuotaKey } from '../billing/tariffQuotas';
import type { RouteDeps } from './deps';
import { sendError } from './helpers';

/**
 * B579: списывает единицу квоты до вызова модели. Исчерпанная квота — 402
 * `quota_exhausted` с названием квоты и тарифом, где её больше; это не 429:
 * частоту запросов вошедших не ограничиваем (B557).
 */
export function requireTariffQuota(
  deps: Partial<Pick<RouteDeps, 'config' | 'billingRepository'>>,
  request: FastifyRequest,
  reply: FastifyReply,
  candidateId: string,
  key: QuotaKey,
  unitKey: string,
): boolean {
  if (deps.config?.billingEnforcement !== true || !deps.billingRepository) return true;
  const now = new Date().toISOString();
  if (key === 'applications' && deps.billingRepository.ladder.applicationsGuarded(candidateId, unitKey, now)) {
    request.log.warn({ guard: 'applications_per_day' }, 'automation-guard');
    sendError(reply, request, 429, 'too_many_requests', 'Слишком много откликов за сутки. Попробуйте завтра.', true);
    return false;
  }
  const result = deps.billingRepository.consumeQuota(
    candidateId,
    key,
    unitKey,
    new Date().toISOString(),
  );
  if (result.kind === 'allowed') return true;
  const { status } = result;
  sendError(
    reply,
    request,
    402,
    'quota_exhausted',
    quotaExhaustedMessage(status),
    false,
    undefined,
    {
      quota: status.key,
      label: status.label,
      limit: status.limit,
      used: status.used,
      plan: result.plan,
      upgradePlan: status.upgradePlan,
    },
  );
  return false;
}

/** Возвращает единицу квоты, если модель не дала результат. */
export function releaseTariffQuota(
  deps: Partial<Pick<RouteDeps, 'config' | 'billingRepository'>>,
  candidateId: string,
  key: QuotaKey,
  unitKey: string,
  request?: { readonly log: { warn(fields: object, message: string): void } },
): boolean {
  if (deps.config?.billingEnforcement !== true || !deps.billingRepository) return true;
  const released = deps.billingRepository.releaseQuota(candidateId, key, unitKey);
  if (!released) request?.log.warn({ guard: 'release_failed', quota: key }, 'quota-unit-not-released');
  return released;
}

/**
 * LinkedIn — только на Max (решение владельца 06.12, сетка лендинга): черновики, разбор профиля, очередь постов,
 * стратегия. Без включённого биллинга и для аккаунтов без квот ворота открыты. Отказ тот же, что у общей
 * таблицы функций (B836): 402 `feature_locked`.
 */
export function requireLinkedinPlan(
  deps: Partial<Pick<RouteDeps, 'config' | 'billingRepository'>>,
  request: FastifyRequest,
  reply: FastifyReply,
  candidateId: string,
): boolean {
  if (deps.config?.billingEnforcement !== true || !deps.billingRepository) return true;
  const ladder = deps.billingRepository.ladder;
  const account = ladder.account(candidateId, new Date().toISOString());
  if (account.unlimited || account.plan === 'max') return true;
  const { label, minPlan } = TARIFF_FEATURES.linkedin_management;
  sendError(reply, request, 402, 'feature_locked', featureLockedMessage('linkedin_management'), false, undefined, {
    feature: 'linkedin_management',
    label,
    plan: account.plan,
    requiredPlan: minPlan,
    requiredPlanName: FEATURE_PLAN_NAMES[minPlan],
  });
  return false;
}
