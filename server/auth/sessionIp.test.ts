import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { createApp, login, resources } from './authRoutesTestSupport';
import { ensureSessionDeviceHashSchema, purgeExpiredSessions } from './sessionRepository';

const PUBLIC_IP = '5.255.255.7';

async function appWithDatabase(logLines?: string[]) {
  const app = await createApp(
    undefined,
    undefined,
    undefined,
    {},
    {
      ...(logLines ? { logDestination: { write: (line: string) => logLines.push(line) } } : {}),
    },
  );
  return { app, databasePath: join(resources.at(-1)!.directory, 'app.db') };
}

function stored(databasePath: string) {
  const database = new DatabaseSync(databasePath);
  const rows = database
    .prepare('SELECT ip, impersonated_by FROM sessions ORDER BY rowid')
    .all() as Array<{ ip: string | null; impersonated_by: string | null }>;
  database.close();
  return rows.map((row) => ({ ...row }));
}

function signIn(
  app: Awaited<ReturnType<typeof createApp>>,
  remoteAddress: string,
  forwardedFor?: string,
  deviceId?: string,
) {
  return app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    remoteAddress,
    headers: {
      origin: 'http://localhost:3000',
      ...(forwardedFor ? { 'x-forwarded-for': forwardedFor } : {}),
      ...(deviceId ? { 'x-openqareer-device-id': deviceId } : {}),
    },
    payload: { username: 'candidate.test', password: 'candidate-password-for-tests' },
  });
}

describe('B843: IP of a sign-in session', () => {
  it('adds the column to an existing sessions table and can run again', () => {
    const database = new DatabaseSync(':memory:');
    database.exec('CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id TEXT)');
    database.exec("INSERT INTO sessions VALUES ('old', 'u')");
    ensureSessionDeviceHashSchema(database);
    ensureSessionDeviceHashSchema(database);
    expect({ ...database.prepare('SELECT ip FROM sessions').get() }).toEqual({ ip: null });
  });

  it('takes the address from the trusted proxy and returns it only in the account', async () => {
    const lines: string[] = [];
    const { app, databasePath } = await appWithDatabase(lines);
    const signedIn = await signIn(app, '127.0.0.1', PUBLIC_IP);
    expect(stored(databasePath)).toEqual([{ ip: PUBLIC_IP, impersonated_by: null }]);
    const cookie = String(signedIn.headers['set-cookie']).split(';')[0];
    const account = await app.inject({
      method: 'GET',
      url: '/api/v1/account',
      headers: { cookie },
    });
    expect(account.json().data.sessions[0].ip).toBe(PUBLIC_IP);
    expect(signedIn.body).not.toContain(PUBLIC_IP);
    expect(lines.filter((line) => line.includes(PUBLIC_IP))).toEqual([]);
  });

  it('ignores X-Forwarded-For from an untrusted address', async () => {
    const { app, databasePath } = await appWithDatabase();
    await signIn(app, PUBLIC_IP, '8.8.8.8');
    expect(stored(databasePath)).toEqual([{ ip: PUBLIC_IP, impersonated_by: null }]);
  });

  it('writes no address for an administrator signed in as the candidate', async () => {
    const { app, databasePath } = await appWithDatabase();
    const admin = await login(app, 'admin.test', 'admin-password-for-tests');
    const headers = { cookie: admin.cookie, origin: 'http://localhost:3000' };
    const users = await app.inject({ method: 'GET', url: '/api/v1/admin/users', headers });
    const target = (users.json().data.users as Array<{ id: string; username: string }>).find(
      (user) => user.username === 'candidate.test',
    )!;
    const impersonated = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/users/${target.id}/impersonate`,
      remoteAddress: PUBLIC_IP,
      headers,
    });
    expect(impersonated.statusCode).toBe(200);
    const cookie = String(impersonated.headers['set-cookie']).split(';')[0];
    await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      remoteAddress: PUBLIC_IP,
      headers: { cookie },
    });
    const row = stored(databasePath).find((item) => item.impersonated_by);
    expect(row).toMatchObject({ ip: null });
  });

  it('does not give candidate addresses to an administrator signed in as them', async () => {
    const { app } = await appWithDatabase();
    await signIn(app, PUBLIC_IP, undefined, '3f1c2b9a-1111-4222-8333-944455556666');
    const admin = await login(app, 'admin.test', 'admin-password-for-tests');
    const headers = { cookie: admin.cookie, origin: 'http://localhost:3000' };
    const users = await app.inject({ method: 'GET', url: '/api/v1/admin/users', headers });
    const target = (users.json().data.users as Array<{ id: string; username: string }>).find(
      (user) => user.username === 'candidate.test',
    )!;
    const impersonated = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/users/${target.id}/impersonate`,
      headers,
    });
    const cookie = String(impersonated.headers['set-cookie']).split(';')[0];
    const account = await app.inject({
      method: 'GET',
      url: '/api/v1/account',
      headers: { cookie },
    });
    expect(account.statusCode).toBe(200);
    expect(account.json().data.sessions.length).toBeGreaterThan(1);
    expect(account.body).not.toContain(PUBLIC_IP);
  });

  it('removes expired sessions together with their address', () => {
    const database = new DatabaseSync(':memory:');
    database.exec('CREATE TABLE sessions (token_hash TEXT, user_id TEXT, expires_at TEXT)');
    ensureSessionDeviceHashSchema(database);
    database.exec(
      `INSERT INTO sessions (token_hash, expires_at, ip) VALUES
        ('dead', '2026-12-01T00:00:00.000Z', '5.255.255.7'),
        ('live', '2027-01-01T00:00:00.000Z', '8.8.8.8')`,
    );
    expect(purgeExpiredSessions(database, new Date('2026-12-08T00:00:00.000Z'))).toBe(1);
    expect(database.prepare('SELECT token_hash FROM sessions').all()).toHaveLength(1);
  });
});
