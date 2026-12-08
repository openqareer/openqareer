import { describe, expect, it } from 'vitest';
import { cluster, LETTER } from './testHelpers/letterApprovalHarness';
import { createApp, login } from './testHelpers/vacancyPitchHarness';

const ORIGIN = 'http://localhost:3000';
const APPROVE = '/api/v1/candidate/vacancies/cluster-99/letter-approvals';
const HISTORY = '/api/v1/candidate/profile/history';

async function stand() {
  const { app, auth, candidates } = await createApp([{ ...cluster }]);
  const { cookie } = await login(app);
  const approve = () =>
    app.inject({
      method: 'POST',
      url: APPROVE,
      headers: { cookie, origin: ORIGIN },
      payload: LETTER,
    });
  const read = (query: string, as = cookie) =>
    app.inject({ method: 'GET', url: `${HISTORY}${query}`, headers: { cookie: as } });
  return { app, auth, candidates, approve, read };
}

const actionTexts = (entries: Array<{ entry?: string; text?: string }>) =>
  entries.filter((item) => item.entry === 'action').map((item) => item.text);

describe('история профиля: что сделал openqareer', { timeout: 90_000 }, () => {
  it('одобренное письмо попадает в ленту один раз и не меняет прежний ответ', async () => {
    const { approve, read } = await stand();
    expect((await approve()).statusCode).toBe(200);
    expect((await approve()).statusCode).toBe(200);
    const data = (await read('?view=actions')).json().data;
    const letters = actionTexts(data.entries).filter((text) =>
      text?.startsWith('подготовил письмо'),
    );
    expect(letters).toHaveLength(1);
    expect(letters[0]).toContain(`«${cluster.canonicalTitle}»`);
    expect(data.counts.actions).toBe(data.total);
    const plain = (await read('')).json().data;
    expect(actionTexts(plain.entries)).toHaveLength(0);
    expect(plain.counts).toBeUndefined();
    const edits = (await read('?view=edits')).json().data;
    expect(actionTexts(edits.entries)).toHaveLength(0);
    expect(edits.counts.actions).toBe(data.total);
  });

  it('отметка кандидата «отправлен» не выдаётся за дело openqareer', async () => {
    const { app, approve, read, candidates } = await stand();
    const { applicationId } = (await approve()).json().data as { applicationId: string };
    const { cookie } = await login(app);
    const me = await app.inject({
      method: 'GET',
      url: '/api/v1/candidate/me',
      headers: { cookie },
    });
    const candidateId = me.json().data.candidate.id as string;
    const application = candidates.getApplication(candidateId, applicationId)!;
    candidates.patchApplication(candidateId, applicationId, {
      expectedVersion: application.version,
      stage: 'applied',
    });
    const data = (await read('?view=actions')).json().data;
    expect(actionTexts(data.entries).filter((text) => text?.includes('отклик'))).toHaveLength(0);
  });

  it('без входа — 401, чужой кандидат чужих действий не видит', async () => {
    const { app, auth, candidates, approve, read } = await stand();
    await approve();
    expect((await app.inject({ method: 'GET', url: `${HISTORY}?view=all` })).statusCode).toBe(401);
    await auth.seedAccounts(
      [{ username: 'candidate.other', password: 'candidate-other-password', role: 'candidate' }],
      candidates,
    );
    const other = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { origin: ORIGIN },
      payload: { username: 'candidate.other', password: 'candidate-other-password' },
    });
    const response = await read('?view=all', String(other.headers['set-cookie']).split(';')[0]);
    expect(response.statusCode).toBe(200);
    expect(response.json().data.counts.actions).toBe(0);
    expect(actionTexts(response.json().data.entries)).toHaveLength(0);
  });
});
