import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { MIGRATION_41 } from '../executiveRequestSchema';
import { SealedText } from '../sealedText';
import { exportExecutiveRequests } from './executiveRequestStore';

describe('B835: заявки Executive после снятия тарифа', () => {
  it('ранее отправленная заявка остаётся в выгрузке данных кандидата', () => {
    const database = new DatabaseSync(':memory:');
    database.exec('CREATE TABLE candidates (id TEXT PRIMARY KEY) STRICT');
    database.exec(MIGRATION_41);
    database.prepare('INSERT INTO candidates (id) VALUES (?)').run('candidate-1');
    const sealedText = new SealedText(Buffer.alloc(32, 8));
    const cipher = sealedText.seal(
      JSON.stringify({ task: 'Найти CTO', timeline: 'До конца года' }),
      'executive-request:v1:candidate-1:request-1',
    );
    database
      .prepare(
        'INSERT INTO executive_requests (id, candidate_id, idempotency_digest, payload_digest, request_cipher, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run(
        'request-1',
        'candidate-1',
        'idempotency-digest',
        'payload-digest',
        cipher,
        'waitlisted',
        '2026-10-10T08:00:00.000Z',
        '2026-10-10T08:00:00.000Z',
      );

    expect(exportExecutiveRequests(database, sealedText, 'candidate-1')).toEqual([
      expect.objectContaining({
        task: 'Найти CTO',
        timeline: 'До конца года',
        status: 'waitlisted',
        profileSharingConsent: false,
      }),
    ]);
    database.close();
  });
});
