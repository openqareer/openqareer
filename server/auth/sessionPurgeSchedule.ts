import type { DatabaseSync } from 'node:sqlite';
import { purgeExpiredSessions, type SessionDeletionLog } from './sessionRepository';

const FIRST_RUN_DELAY_MS = 60_000;
const PURGE_EVERY_MS = 60 * 60_000;

/** B843: без новых входов истёкшие сессии (а с ними IP) иначе лежали бы в базе. */
export function scheduleSessionPurge(
  database: DatabaseSync,
  log: SessionDeletionLog & { error(fields: Record<string, unknown>, message: string): void },
): () => void {
  const run = () => {
    try {
      const deleted = purgeExpiredSessions(database, new Date());
      if (deleted > 0) log.info({ reason: 'expired', deleted }, 'auth-sessions-deleted');
    } catch (error) {
      log.error(
        { errorName: error instanceof Error ? error.name : 'UnknownError' },
        'session-purge-failed',
      );
    }
  };
  const first = setTimeout(run, FIRST_RUN_DELAY_MS);
  const repeat = setInterval(run, PURGE_EVERY_MS);
  first.unref();
  repeat.unref();
  return () => {
    clearTimeout(first);
    clearInterval(repeat);
  };
}
