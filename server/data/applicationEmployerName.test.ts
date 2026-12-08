import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { SqliteCandidateStore } from './sqliteCandidateStore';

function companyInResponse(company: string): string | undefined {
  const store = new SqliteCandidateStore({ databasePath: ':memory:', encryptionKey: randomBytes(32) });
  const candidate = store.createCandidate({ dataClass: 'synthetic', locale: 'ru-RU' });
  store.createApplication(candidate.id, {
    stage: 'applied',
    vacancy: { title: 'CTO', company, url: 'https://example.test/v', source: 'other' },
  });
  return store.listApplications(candidate.id)[0]?.vacancy?.company;
}

describe('отклик: замена площадки не считается названием компании', () => {
  it.each(['Компания не указана', 'Tech Company', 'Unknown'])('«%s» — компании нет', (name) => {
    expect(companyInResponse(name)).toBe('');
  });

  it('настоящее название остаётся', () => {
    expect(companyInResponse('Вектор Банк')).toBe('Вектор Банк');
  });
});
