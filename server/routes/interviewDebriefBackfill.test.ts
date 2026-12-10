import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it, vi } from 'vitest';
import type { FastifyBaseLogger } from 'fastify';
import { INTERVIEW_DEBRIEF_DELAY_MS } from '../domain/interviewTiming';
import type { RouteDeps } from './deps';
import { backfillInterviewDebriefs } from './interviewDebriefBackfill';

const HOUR = 3_600_000;
const NOW = new Date('2026-12-09T12:00:00.000Z');
const at = (ms: number) => new Date(NOW.getTime() + ms).toISOString();

function setup(interviews: ReadonlyArray<readonly [string, string | null]>) {
  const database = new DatabaseSync(':memory:');
  database.exec(`
    CREATE TABLE applications (id TEXT PRIMARY KEY, candidate_id TEXT NOT NULL);
    CREATE TABLE application_interviews (id TEXT PRIMARY KEY, application_id TEXT NOT NULL, scheduled_at TEXT);
    INSERT INTO applications VALUES ('a1', 'c1');
  `);
  for (const [id, when] of interviews)
    database.prepare('INSERT INTO application_interviews VALUES (?, ?, ?)').run(id, 'a1', when);
  const recordEvent = vi.fn();
  const deps = {
    candidateActionRepository: { getDatabase: () => database },
    candidateStore: { notificationRepository: { recordEvent } },
  } as unknown as RouteDeps;
  const log = { warn: vi.fn() } as unknown as FastifyBaseLogger;
  return { deps, log, recordEvent };
}

describe('B817: «Как прошло?» для интервью, назначенных раньше', () => {
  it('дописывает будущим, с тем же ключом и сроком, что при записи интервью', () => {
    const { deps, log, recordEvent } = setup([
      ['future', at(24 * HOUR)],
      ['past', at(-48 * HOUR)],
      ['nodate', null],
    ]);
    expect(backfillInterviewDebriefs(deps, log, NOW)).toBe(1);
    const due = new Date(Date.parse(at(24 * HOUR)) + INTERVIEW_DEBRIEF_DELAY_MS).toISOString();
    expect(recordEvent).toHaveBeenCalledWith('c1', {
      kind: 'interview_debrief',
      sourceType: 'interview',
      sourceId: 'future',
      idempotencyKey: 'interview-debrief:future',
      createdAt: due,
      deliverAt: due,
    });
  });

  it('без таблиц интервью ничего не делает и не падает', () => {
    const database = new DatabaseSync(':memory:');
    const deps = {
      candidateActionRepository: { getDatabase: () => database },
      candidateStore: { notificationRepository: { recordEvent: vi.fn() } },
    } as unknown as RouteDeps;
    expect(
      backfillInterviewDebriefs(deps, { warn: vi.fn() } as unknown as FastifyBaseLogger, NOW),
    ).toBe(0);
  });
});
