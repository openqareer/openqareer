import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { createProfileActionReader } from './profileActionReads';

function stand() {
  const database = new DatabaseSync(':memory:');
  database.exec('CREATE TABLE candidates (id TEXT PRIMARY KEY)');
  const reader = createProfileActionReader(database, () => undefined);
  database.exec("INSERT INTO candidates (id) VALUES ('me'), ('other')");
  const attempt = (id: string, owner: string, outcome: string, failure: string | null) => {
    database
      .prepare(
        `INSERT INTO hh_apply_attempts
           (id, candidate_id, vacancy_id, resume_id, outcome, failure_code, started_at, finished_at)
         VALUES (?, ?, 'v', 'r', ?, ?, '2026-12-01T10:00:00.000Z', '2026-12-01T10:01:00.000Z')`,
      )
      .run(id, owner, outcome, failure);
    database
      .prepare('INSERT INTO hh_apply_attempt_cards (attempt_id, card_id) VALUES (?, ?)')
      .run(id, `cluster-${id}`);
  };
  return { reader, attempt };
}

describe('отправки openqareer', () => {
  it('отдаёт только свои успешные, без досланных кандидатом вручную', () => {
    const { reader, attempt } = stand();
    attempt('ok', 'me', 'sent', null);
    attempt('failed', 'me', 'failed', 'timeout');
    attempt('by-hand', 'me', 'sent', 'captcha');
    attempt('foreign', 'other', 'sent', null);
    expect(reader.listOwnSends('me')).toEqual([
      { clusterId: 'cluster-ok', sentAt: '2026-12-01T10:01:00.000Z' },
    ]);
  });
});
