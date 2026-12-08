import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { hhVacancyIdFromUrl } from '../../shared/hhCandidateSession';
import { HH_STATE_MAX_LENGTH, hhNextStage } from '../../shared/hhNegotiationStage';
import type { RouteDeps } from './deps';
import { authenticateCandidate, csrfError, hasSafeMutationOrigin } from './helpers';
import { recordNotificationFromSource } from './notificationRepositoryAccess';
import { ApplicationNotFoundError } from '../data/store/errors';

/**
 * B795: приложение прочитало список откликов hh.ru в окне кандидата и присылает состояние
 * отклика. Чаты для этого не открываются.
 */
const params = z.object({ id: z.string().min(1).max(200) });
const input = z.object({ lastState: z.string().max(HH_STATE_MAX_LENGTH) }).strict();

export function registerHhNegotiationRoutes(app: FastifyInstance, deps: RouteDeps): void {
  const limited = { config: { rateLimit: { max: 600, timeWindow: '1 hour' } } };
  app.put('/api/v1/candidate/applications/:id/hh-state', limited, async (request, reply) => {
    const { candidateStore, authService, config } = deps;
    if (!hasSafeMutationOrigin(request, config)) return csrfError(request, reply);
    const candidate = authenticateCandidate(request, reply, candidateStore, authService, config);
    if (!candidate) return undefined;
    const { id } = params.parse(request.params);
    const { lastState } = input.parse(request.body);
    const current = candidateStore.getApplication(candidate.id, id);
    if (!current) throw new ApplicationNotFoundError(id);
    const next = hhVacancyIdFromUrl(current.vacancy?.url)
      ? hhNextStage(current.stage, lastState)
      : null;
    // Этап, откуда кандидат отклик уже увёл, hh.ru не возвращает.
    if (!next || candidateStore.hasReachedStage?.(candidate.id, id, next) !== false) {
      return { data: current, meta: { requestId: request.id, changed: false } };
    }
    const updated = candidateStore.patchApplication(
      candidate.id,
      id,
      { stage: next, expectedVersion: current.version },
      config.applicationArchiveStaleDays,
    );
    if (next !== 'rejected') {
      recordNotificationFromSource(deps, request, candidate.id, {
        kind: 'employer_reply',
        sourceType: 'application',
        sourceId: id,
        idempotencyKey: `employer-reply:${id}:${updated.version}`,
        invitation: next === 'interview' || next === 'offer',
      });
    }
    return { data: updated, meta: { requestId: request.id, changed: true } };
  });
}
