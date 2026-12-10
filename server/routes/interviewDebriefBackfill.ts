import type { FastifyBaseLogger } from 'fastify';
import { INTERVIEW_DEBRIEF_DELAY_MS } from '../domain/interviewTiming';
import type { RouteDeps } from './deps';
import { notificationRepositoryFor } from './notificationRepositoryAccess';

interface UpcomingRow {
  readonly id: string;
  readonly scheduled_at: string;
  readonly candidate_id: string;
}

/**
 * B817: интервью, назначенные до «Как прошло?», уведомления не имели. При запуске дописываем его
 * тем, чья встреча ещё впереди; ключ тот же, что при записи интервью, поэтому повтор ничего не
 * размножает, а срок «через N часов» не наступил — человек не получит запоздалого сообщения.
 */
export function backfillInterviewDebriefs(
  deps: RouteDeps,
  log: FastifyBaseLogger,
  now: Date = new Date(),
): number {
  const database = deps.candidateActionRepository?.getDatabase() ?? null;
  if (!database) return 0;
  try {
    const tables = database
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('application_interviews', 'applications')",
      )
      .all();
    if (tables.length < 2) return 0;
    const rows = database
      .prepare(
        `SELECT i.id AS id, i.scheduled_at AS scheduled_at, a.candidate_id AS candidate_id
           FROM application_interviews i JOIN applications a ON a.id = i.application_id
          WHERE i.scheduled_at IS NOT NULL AND i.scheduled_at > ?`,
      )
      .all(
        new Date(now.getTime() - INTERVIEW_DEBRIEF_DELAY_MS).toISOString(),
      ) as unknown as UpcomingRow[];
    const repository = notificationRepositoryFor(deps);
    let written = 0;
    for (const row of rows) {
      const deliverAt = new Date(
        Date.parse(row.scheduled_at) + INTERVIEW_DEBRIEF_DELAY_MS,
      ).toISOString();
      if (deliverAt <= now.toISOString()) continue;
      repository.recordEvent(row.candidate_id, {
        kind: 'interview_debrief',
        sourceType: 'interview',
        sourceId: row.id,
        idempotencyKey: `interview-debrief:${row.id}`,
        createdAt: deliverAt,
        deliverAt,
      });
      written += 1;
    }
    return written;
  } catch (error) {
    log.warn({ err: error }, 'interview-debrief-backfill-failed');
    return 0;
  }
}
