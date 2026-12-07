import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { FREE_SELECTION_FIT_LIMIT } from '../routes/fitSelectionSweep';
import type { RouteDeps } from '../routes/deps';
import { authenticateCandidate, withDeps } from '../routes/helpers';
import { readCampaign } from '../routes/campaignContext';
import { calendarMonthPeriod } from './tariffQuotas';

/**
 * B579: остаток квот за текущий период — для экрана «Тарифы» и мест, где квота
 * тратится. Без включённого биллинга квот нет: `unlimited`, как и доступ к ИИ.
 */
function handleGetQuotas(deps: RouteDeps, request: FastifyRequest, reply: FastifyReply) {
  const { candidateStore, authService, config, billingRepository } = deps;
  const candidate = authenticateCandidate(request, reply, candidateStore, authService, config);
  if (!candidate) return undefined;
  reply.header('Cache-Control', 'no-store');
  const now = new Date().toISOString();
  // Репозитория нет только у базы `:memory:` (тесты): событий откликов там не читаем.
  const applicationPeriod = billingRepository?.getApplicationPeriod(candidate.id, now) ?? {
    ...calendarMonthPeriod(now),
    calendarMonth: true,
    sent: 0,
    invited: 0,
  };
  if (config.billingEnforcement !== true || !billingRepository) {
    return {
      data: {
        plan: null,
        unlimited: true,
        period: null,
        quotas: [],
        fitPercentLimit: null,
        ladder: null,
        consultation: null,
        applicationPeriod,
      },
      meta: { requestId: request.id },
    };
  }
  const summary = billingRepository.getQuotaSummary(candidate.id, now);
  const selected = readCampaign(candidateStore, candidate.id).roles.value.length;
  return {
    data: {
      ...summary,
      applicationPeriod,
      ladder: billingRepository.ladder.getState(candidate.id, selected, now),
      consultation: billingRepository.consultation.getState(
        candidate.id,
        now,
        config.coachDialogTurnCeiling ?? 60,
      ),
      fitPercentLimit: summary.plan === 'free' ? FREE_SELECTION_FIT_LIMIT : null,
    },
    meta: { requestId: request.id },
  };
}

export function registerQuotaRoutes(app: FastifyInstance, deps: RouteDeps): void {
  app.get('/api/v1/candidate/billing/quotas', withDeps(deps, handleGetQuotas));
}
