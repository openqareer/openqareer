import type { DatabaseSync } from 'node:sqlite';
import type { QuotaPeriod } from './tariffQuotas';

/** B843: отклики за тот же период, по которому считается лимит откликов. */
export interface ApplicationPeriod {
  readonly startedAt: string;
  readonly endsAt: string | null;
  /** `true` — календарный месяц UTC, `false` — период подписки. */
  readonly calendarMonth: boolean;
  readonly sent: number;
  readonly invited: number;
}

/**
 * Отклик считается в периоде, где он впервые дошёл до стадии: повторная отметка (квитанция,
 * возврат из архива) не отправляет его заново. Приглашение — `interview` или `offer`.
 */
export function readApplicationPeriod(
  database: DatabaseSync,
  candidateId: string,
  period: QuotaPeriod,
  calendarMonth: boolean,
): ApplicationPeriod {
  const count = (first: 'sent' | 'invited') => {
    const stages = first === 'sent' ? ['applied'] : ['interview', 'offer'];
    const row = database
      .prepare(
        `SELECT COUNT(*) AS total FROM (
           SELECT MIN(julianday(occurred_at)) AS reached_at FROM application_events
            WHERE candidate_id = ? AND to_stage IN (${stages.map(() => '?').join(', ')})
            GROUP BY application_id
         ) WHERE reached_at >= julianday(?) AND reached_at < julianday(?)`,
      )
      .get(candidateId, ...stages, period.startedAt, period.endsAt) as { total: number };
    return row.total;
  };
  return {
    startedAt: period.startedAt,
    endsAt: period.endsAt,
    calendarMonth,
    sent: count('sent'),
    invited: count('invited'),
  };
}
