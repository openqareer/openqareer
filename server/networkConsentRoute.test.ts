import { describe, expect, it } from 'vitest';
import {
  connectLinkedIn,
  createNetworkEnv,
  importContacts,
  jane,
  john,
  origin,
  registerMember,
  secondCircle,
  type NetworkEnv,
} from './networkTestEnv';

/** C9: два переключателя «Аккаунт › Данные» действуют на круг знакомых. */
type Capability = 'connection_referrals' | 'intro_broker';

const toggle = async (env: NetworkEnv, auth: string, capability: Capability, on: boolean) => {
  const response = await env.app.inject({
    method: on ? 'POST' : 'DELETE',
    url: `/api/v1/me/consents/${capability}`,
    headers: { authorization: auth, origin },
    ...(on ? { payload: { versionId: `${capability}-v1.0` } } : {}),
  });
  expect(response.statusCode).toBe(200);
};

const firstCircle = async (env: NetworkEnv, auth: string) => {
  const response = await env.app.inject({
    url: '/api/v1/candidate/vacancies/cluster-nw/connection-circles',
    headers: { authorization: auth },
  });
  expect(response.statusCode).toBe(200);
  return response.body;
};

async function twoMembers() {
  const env = await createNetworkEnv();
  const viewer = await registerMember(env, 'viewer@example.com');
  const broker = await registerMember(env, 'broker@example.com', { fullName: 'Пётр Посредник' });
  connectLinkedIn(env, viewer.candidateId, 'viewer');
  connectLinkedIn(env, broker.candidateId, 'broker');
  await importContacts(env.app, viewer.authorization, [jane]);
  await importContacts(env.app, broker.authorization, [john]);
  return { env, viewer, broker };
}

describe('согласия о связях', () => {
  it('без записи всё работает как раньше', async () => {
    const { env, viewer } = await twoMembers();
    expect(await firstCircle(env, viewer.authorization)).toContain('Jane Roe');
    expect((await secondCircle(env.app, viewer.authorization)).body).toContain('Пётр Посредник');
  });

  it('«Связи для рекомендаций» выключены — знакомых нет, включены снова — есть', async () => {
    const { env, viewer } = await twoMembers();
    await toggle(env, viewer.authorization, 'connection_referrals', false);
    const hidden = await firstCircle(env, viewer.authorization);
    expect(hidden).not.toContain('Jane Roe');
    expect(hidden).not.toContain('Пётр Посредник');
    await toggle(env, viewer.authorization, 'connection_referrals', true);
    expect(await firstCircle(env, viewer.authorization)).toContain('Jane Roe');
  });

  it('«Посредник» выключен — другим его не предлагают, свои знакомые остаются', async () => {
    const { env, viewer, broker } = await twoMembers();
    await toggle(env, broker.authorization, 'intro_broker', false);
    const second = await secondCircle(env.app, viewer.authorization);
    expect(second.body).not.toContain('Пётр Посредник');
    expect(second.body).not.toContain('John Doe');
    expect(await firstCircle(env, broker.authorization)).toContain('John Doe');
    await toggle(env, broker.authorization, 'intro_broker', true);
    expect((await secondCircle(env.app, viewer.authorization)).body).toContain('Пётр Посредник');
  });
});
