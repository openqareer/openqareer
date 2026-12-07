import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { calendarMonthPeriod } from './billing/tariffQuotas';
import { createApp, login } from './testHelpers/vacancyPitchHarness';

async function stand() {
  const { app, databasePath } = await createApp([], { billingEnforcement: true });
  const { cookie, candidateId } = await login(app);
  const read = async () =>
    (await app.inject({ method: 'GET', url: '/api/v1/candidate/billing/quotas', headers: { cookie } })).json().data;
  const write = (operation: (database: DatabaseSync) => void) => {
    const database = new DatabaseSync(databasePath);
    try {
      database.exec('PRAGMA foreign_keys = OFF');
      operation(database);
    } finally {
      database.close();
    }
  };
  /** Отклик с переходами стадий: `[стадия, когда]`. */
  const seed = (applicationId: string, stages: ReadonlyArray<readonly [string, string]>, owner = candidateId) =>
    write((database) => {
      const insert = database.prepare(
        `INSERT INTO application_events
           (id, application_id, candidate_id, kind, from_stage, to_stage, occurred_at, recorded_at, provenance)
         VALUES (?, ?, ?, 'stage', NULL, ?, ?, ?, 'candidate')`,
      );
      for (const [stage, at] of stages) insert.run(randomUUID(), applicationId, owner, stage, at, at);
    });
  return { read, seed, write };
}

function activateBasic(database: DatabaseSync) {
  const { id: userId } = database.prepare('SELECT id FROM users').get() as { id: string };
  const now = new Date().toISOString();
  const ends = new Date(Date.now() + 30 * 24 * 60 * 60 * 1_000).toISOString();
  database
    .prepare(
      `INSERT INTO billing_subscriptions (user_id, plan_id, status, current_period_started_at,
         current_period_ends_at, next_charge_at, auto_renew, parent_invoice_id, last_invoice_id, created_at, updated_at)
       VALUES (?, 'basic', 'active', ?, ?, NULL, 0, 1, 1, ?, ?)`,
    )
    .run(userId, now, ends, now, now);
}

describe('отклики за период квоты (B843)', { timeout: 90_000 }, () => {
  it('Free: календарный месяц; разные отклики, впервые отправленные и приглашённые в нём', async () => {
    const { read, seed } = await stand();
    const now = new Date().toISOString();
    const month = calendarMonthPeriod(now);
    const before = new Date(Date.parse(month.startedAt) - 1_000).toISOString();
    // отправлен и приглашён сейчас, оффер не считается вторым приглашением
    seed('a', [['applied', now], ['applied', now], ['interview', now], ['offer', now]]);
    // отправлен раньше (повторная отметка не в счёт), приглашён в этом месяце сразу оффером
    seed('b', [['applied', before], ['applied', now], ['offer', now]]);
    // только ответ компании — не приглашение; приглашение прошлого периода не в счёт
    seed('c', [['applied', month.startedAt], ['responded', now]]);
    seed('d', [['interview', before]]);
    seed('e', [['saved', now]]);
    seed('f', [['applied', now], ['interview', now]], 'someone-else');

    expect((await read()).applicationPeriod).toEqual({
      startedAt: month.startedAt, endsAt: month.endsAt, calendarMonth: true, sent: 2, invited: 2,
    });
  });

  it('платный тариф: период подписки, calendarMonth false', async () => {
    const { read, seed, write } = await stand();
    write(activateBasic);
    seed('old', [['applied', '2000-01-01T00:00:00.000Z']]);
    seed('new', [['applied', new Date().toISOString()]]);

    const data = await read();
    expect(data.applicationPeriod).toEqual({
      startedAt: data.period.startedAt, endsAt: data.period.endsAt, calendarMonth: false, sent: 1, invited: 0,
    });
  });
});
