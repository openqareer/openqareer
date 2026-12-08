import { beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../app';
import { SqliteCandidateStore } from '../data/sqliteCandidateStore';
import { EMPTY_RESUME_DRAFT } from '../domain/resumeDraft';
import { apps, config, noSessions, stores, successProvider } from '../appTestHarness';
import type { PlaceCountRow } from '../vacancies/conditionPlaceCounts';
import { forgetPlaceCountsForTests } from './conditionPlaceCountsRoutes';

/** B839: числа мест «Условий поиска» считаются без фильтра географии, прочие условия действуют. */
const URL_PATH = '/api/v1/candidate/condition-place-counts';
const ROLE = 'Инженер данных';

function row(id: string, location: string, extra: Partial<PlaceCountRow> = {}): PlaceCountRow {
  return { id, title: ROLE, company: `Компания ${id}`, location, isRemote: false, ...extra };
}

const ROWS: PlaceCountRow[] = [
  row('msk', 'Москва'),
  row('kzn', 'Казань'),
  // Та же вакансия из второго источника — одно число, как кластер подборки.
  row('kzn-copy', 'Казань', { company: 'Компания kzn' }),
  row('beg', 'Белград, Сербия'),
  row('cheap', 'Казань', { salary: { from: 50_000, to: 60_000, currency: 'RUB' } as never }),
  row('other-role', 'Казань', { title: 'Бухгалтер' }),
  row('skip-me', 'Белград, Сербия'),
  row('gone', 'Белград, Сербия'),
  row('remote', 'Москва', { isRemote: true, remoteScope: 'global' }),
];

async function createApp(rows: () => Promise<PlaceCountRow[] | null> = async () => ROWS) {
  const candidateStore = new SqliteCandidateStore({
    databasePath: ':memory:',
    encryptionKey: config.dataEncryptionKey,
  });
  const candidate = candidateStore.createCandidate({ dataClass: 'synthetic', locale: 'ru-RU' });
  candidateStore.saveResumeDraft(candidate.id, { ...EMPTY_RESUME_DRAFT, targetRole: ROLE }, []);
  const reads: Array<Record<string, unknown>> = [];
  const engine = {
    getPlaceRowsAsync: async (profile: Record<string, unknown>) => {
      reads.push(profile);
      return rows();
    },
    getMatchedVacanciesAsync: async () => {
      throw new Error('подсчёт мест не читает подборку');
    },
    closedSelection: () => new Set(['gone']),
    restore: () => ({ clusters: 0, sources: 0 }),
  };
  const app = await buildApp({
    config,
    coachProvider: successProvider,
    candidateStore,
    authService: noSessions,
    multiSourceVacancyEngine: engine as never,
    serveStatic: false,
  });
  apps.push(app);
  stores.push(candidateStore);
  const authorization = `Bearer ${candidate.accessToken}`;
  const get = () => app.inject({ method: 'GET', url: URL_PATH, headers: { authorization } });
  return { app, candidateStore, candidate, authorization, reads, get };
}

type Place = { location?: string; count: number };

const countsByLocation = (places: Place[]) =>
  places.reduce<Record<string, number>>(
    (sum, place) => ({
      ...sum,
      [place.location ?? '']: (sum[place.location ?? ''] ?? 0) + place.count,
    }),
    {},
  );

describe('condition place counts', () => {
  beforeEach(() => forgetPlaceCountsForTests());

  it('counts places outside the saved conditions and keeps the other conditions', async () => {
    const { app, authorization, get, reads } = await createApp();
    const saved = await app.inject({
      method: 'PUT',
      url: '/api/v1/candidate/decision-profile',
      headers: { authorization, origin: 'http://localhost:3000' },
      payload: {
        citizenship: [],
        searchLocations: ['Москва'],
        languages: [],
        workFormats: [],
        salaryFloor: 100_000,
        salaryCurrency: 'RUB',
        hasFamily: false,
      },
    });
    expect(saved.statusCode).toBe(200);
    await app.inject({
      method: 'POST',
      url: '/api/v1/candidate/vacancy-skips',
      headers: { authorization, origin: 'http://localhost:3000' },
      payload: { clusterId: 'cluster-skip-me', reasonId: 'geo-format', origin: 'vacancy_card' },
    });

    const response = await get();

    expect(response.statusCode).toBe(200);
    const { data } = response.json();
    expect(countsByLocation(data.places)).toEqual({
      Москва: 2,
      Казань: 1,
      'Белград, Сербия': 1,
    });
    expect(data.remote).toBe(1);
    expect(data.remoteFrom).toEqual({ ru: 1, any: 1 });
    expect(reads[0]).not.toHaveProperty('matchGeography');
  });

  it('reads the pool once for repeated and parallel requests', async () => {
    const { get, reads } = await createApp();

    await Promise.all([get(), get()]);
    await get();

    expect(reads).toHaveLength(1);
  });

  it('answers without numbers when the pool cannot be counted whole', async () => {
    const { get } = await createApp(async () => null);

    const response = await get();

    expect(response.statusCode).toBe(200);
    expect(response.json().data).toBeNull();
  });

  it('is closed without a candidate session', async () => {
    const { app, reads } = await createApp();

    const response = await app.inject({ method: 'GET', url: URL_PATH });

    expect(response.statusCode).toBe(401);
    expect(reads).toHaveLength(0);
  });

  it('counts for the candidate of the session only', async () => {
    const { get, reads, candidate } = await createApp();

    await get();

    expect(reads.map((read) => read.candidateId)).toEqual([candidate.id]);
  });

  // Плитка «Удалённо» сама меняет формат: её число не должно зависеть от сохранённого выбора.
  it('counts remote and on-site places whatever work format is saved', async () => {
    const { app, authorization, get } = await createApp();
    await app.inject({
      method: 'PUT',
      url: '/api/v1/candidate/decision-profile',
      headers: { authorization, origin: 'http://localhost:3000' },
      payload: {
        citizenship: [],
        languages: [],
        workFormats: ['office'],
        salaryCurrency: 'RUB',
        hasFamily: false,
      },
    });

    const { data } = (await get()).json();

    expect(data.remote).toBe(1);
    expect(countsByLocation(data.places).Москва).toBe(2);
  });

  it('keeps the copy with a salary when sources disagree', async () => {
    const salary = { from: 300_000, to: 400_000, currency: 'RUB' } as never;
    const { app, authorization, get } = await createApp(async () => [
      row('with', 'Казань', { company: 'Одна', salary }),
      row('without', 'Казань', { company: 'Одна' }),
    ]);
    await app.inject({
      method: 'PUT',
      url: '/api/v1/candidate/decision-profile',
      headers: { authorization, origin: 'http://localhost:3000' },
      payload: {
        citizenship: [],
        languages: [],
        workFormats: [],
        salaryCurrency: 'RUB',
        showWithoutSalary: false,
        hasFamily: false,
      },
    });

    const { data } = (await get()).json();

    expect(countsByLocation(data.places)).toEqual({ Казань: 1 });
  });

  it('answers without numbers instead of growing the queue', async () => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const { app, candidateStore, get, reads } = await createApp(async () => {
      await held;
      return ROWS;
    });
    const ask = () => {
      const other = candidateStore.createCandidate({ dataClass: 'synthetic', locale: 'ru-RU' });
      const headers = { authorization: `Bearer ${other.accessToken}` };
      return app.inject({ method: 'GET', url: URL_PATH, headers });
    };
    const waiting = [get(), ask(), ask(), ask()];
    await new Promise((resolve) => setTimeout(resolve, 20));

    const overflow = await ask();

    expect(overflow.json().data).toBeNull();
    release();
    const answered = await Promise.all(waiting);
    expect(answered.every((response) => response.json().data !== null)).toBe(true);
    expect(reads).toHaveLength(4);
  });

  it('counts on-site foreign rows of companies that help with relocation', async () => {
    const rows = [
      row('helps', 'Амстердам, Нидерланды', { company: 'ASML' }),
      row('home', 'Москва', { company: 'ASML' }),
      row('remote-helps', 'Берлин, Германия', { company: 'ASML', isRemote: true }),
      row('silent', 'Белград, Сербия'),
    ];
    const { app, authorization, get } = await createApp(async () => rows);
    const put = (payload: Record<string, unknown>) =>
      app.inject({
        method: 'PUT',
        url: '/api/v1/candidate/decision-profile',
        headers: { authorization, origin: 'http://localhost:3000' },
        payload: { citizenship: [], languages: [], workFormats: [], ...payload },
      });

    expect((await put({ relocationHelpOnly: true })).json().data.relocationHelpOnly).toBe(true);
    // Экран, не знающий о поле, его не стирает.
    expect((await put({})).json().data.relocationHelpOnly).toBe(true);
    const { data } = (await get()).json();

    expect(data.relocationHelp).toBe(1);
    // Числа стран чип не сужает.
    expect(countsByLocation(data.places)['Белград, Сербия']).toBe(1);
    // Выключенное не хранится: старая открытая вкладка читает профиль строгой схемой.
    expect((await put({ relocationHelpOnly: false })).json().data).not.toHaveProperty(
      'relocationHelpOnly',
    );
  });
});
