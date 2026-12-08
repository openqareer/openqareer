/**
 * B702: перенос фактов подбора в процессе обслуживания, пачка за пачкой с паузой, чтобы сбор и
 * веб-сервер писали между ними. После последней пачки таймер больше не ставится.
 */
import type { DatabaseSync } from 'node:sqlite';
import { backfillMatchFactsBatch, ensureMatchFacts, isMatchFactsReady } from './matchFactsTable';

interface FactsLog {
  info(details: Record<string, unknown>, message: string): void;
  error(details: Record<string, unknown>, message: string): void;
}

const FIRST_RUN_MS = 3 * 60_000;
const PAUSE_MS = 200;
const RETRY_MS = 60_000;
const BATCH_ROWS = 1_000;
const LOG_EVERY_BATCHES = 100;

export function scheduleMatchFacts(database: DatabaseSync, log: FactsLog): () => void {
  let timer: NodeJS.Timeout | undefined;
  let batches = 0;
  let prepared = false;
  const startedAt = Date.now();
  const next = (delay: number) => {
    timer = setTimeout(run, delay);
    timer.unref();
  };
  const run = () => {
    try {
      if (isMatchFactsReady(database)) return;
      if (!prepared) {
        ensureMatchFacts(database);
        prepared = true;
      }
      const { completed } = backfillMatchFactsBatch(database, BATCH_ROWS);
      batches += 1;
      const details = { batches, ms: Date.now() - startedAt };
      if (completed) {
        log.info(details, 'match-facts-completed');
        return;
      }
      if (batches % LOG_EVERY_BATCHES === 0) log.info(details, 'match-facts-progress');
      next(PAUSE_MS);
    } catch (error: unknown) {
      log.error(
        { errorName: error instanceof Error ? error.name : 'UnknownError', batches },
        'match-facts-failed',
      );
      next(RETRY_MS);
    }
  };
  next(FIRST_RUN_MS);
  return () => clearTimeout(timer);
}
