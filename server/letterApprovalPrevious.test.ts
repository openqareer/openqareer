import { describe, expect, it } from 'vitest';
import { cluster, LETTER } from './testHelpers/letterApprovalHarness';
import { createApp, login } from './testHelpers/vacancyPitchHarness';

const ORIGIN = 'http://localhost:3000';
const BASE = '/api/v1/candidate/vacancies/cluster-99/letter-approvals';
const OLD = LETTER.body;
const NEW = 'Добрый день. Расскажу о платформе на встрече. Резюме приложено.';

async function stand() {
  const { app, auth, candidates } = await createApp([{ ...cluster }]);
  const { cookie } = await login(app);
  const approve = async (body: string) => {
    const response = await app.inject({
      method: 'POST', url: BASE, headers: { cookie, origin: ORIGIN }, payload: { ...LETTER, body },
    });
    expect(response.statusCode).toBe(200);
    // Снимки упорядочены по времени записи с точностью до миллисекунды.
    await new Promise((resolve) => setTimeout(resolve, 5));
  };
  const read = (path: 'latest' | 'previous', as = cookie) =>
    app.inject({ method: 'GET', url: `${BASE}/${path}`, headers: { cookie: as } });
  return { app, auth, candidates, approve, read };
}

describe('GET …/letter-approvals/previous (B843)', { timeout: 90_000 }, () => {
  it('отдаёт самое свежее одобрение с другим текстом, повтор последнего пропускает', async () => {
    const { approve, read } = await stand();
    await approve(OLD);
    await approve(NEW);
    await approve(NEW);
    const previous = (await read('previous')).json().data;
    const latest = (await read('latest')).json().data;
    expect(latest.approval.body).toBe(NEW);
    expect(previous.approval.body).toBe(OLD);
    // Сверх полей `latest` — адресат того же снимка: возврат одобряет письмо ему же.
    expect(Object.keys(previous.approval).sort()).toEqual(
      [...Object.keys(latest.approval), 'recipient'].sort(),
    );
    expect(previous.approval.recipient).toBeNull();
  });

  it('другого текста нет — approval: null, как у latest без одобрения', async () => {
    const { approve, read } = await stand();
    const empty = (await read('latest')).json().data;
    expect((await read('previous')).json().data).toEqual(empty);
    await approve(OLD);
    await approve(OLD);
    expect((await read('previous')).json().data).toEqual(empty);
  });

  it('без входа — 401, чужой кандидат чужих писем не видит', async () => {
    const { app, auth, candidates, approve, read } = await stand();
    await approve(OLD);
    await approve(NEW);
    expect((await app.inject({ method: 'GET', url: `${BASE}/previous` })).statusCode).toBe(401);
    await auth.seedAccounts(
      [{ username: 'candidate.other', password: 'candidate-other-password', role: 'candidate' }],
      candidates,
    );
    const other = await app.inject({
      method: 'POST', url: '/api/v1/auth/login', headers: { origin: ORIGIN },
      payload: { username: 'candidate.other', password: 'candidate-other-password' },
    });
    const response = await read('previous', String(other.headers['set-cookie']).split(';')[0]);
    expect(response.statusCode).toBe(200);
    expect(response.json().data).toEqual({ approval: null, draft: null });
  });
});
