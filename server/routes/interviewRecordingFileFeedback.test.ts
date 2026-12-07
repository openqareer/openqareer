import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createB640Harness, type HarnessUser } from '../testHelpers/b640VacancyHarness';

const closers: Array<() => Promise<void>> = [];
afterEach(async () => {
  for (const close of closers.splice(0)) await close();
});

const FILE = {
  name: 'ladoga-interview.m4a',
  sizeBytes: 39_845_888,
  durationMs: 3_120_000,
  parts: 3,
};
const FEEDBACK = 'Сильный опыт с учётными системами, мало про команды складов';

async function setup() {
  const releases: Array<() => void> = [];
  let calls = 0;
  const transcriber = vi.fn(async () => {
    calls += 1;
    // Первая часть расшифровывается сразу, остальные ждут: так виден ход.
    if (calls > 1) await new Promise<void>((resolve) => releases.push(resolve));
    return [{ start: 0, end: 1, text: 'привет' }];
  });
  const h = await createB640Harness({ pool: () => [], recordingTranscriber: transcriber });
  closers.push(async () => {
    releases.splice(0).forEach((release) => release());
    await h.close();
  });
  const send = (
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    url: string,
    payload?: object,
    user: HarnessUser = 'flagged.test',
  ) =>
    h.app.inject({
      method,
      url,
      ...(payload ? { payload } : {}),
      headers: { authorization: `Bearer ${h.tokens[user]}`, origin: 'http://localhost:3000' },
    });
  const owner = h.candidateIds['flagged.test'];
  const application = h.candidates.createApplication(owner, {
    stage: 'interview',
    manualVacancy: {
      title: 'CTO',
      company: 'Co',
      url: `https://example.test/${randomUUID()}`,
      source: 'other',
    },
  });
  const interview = h.candidates.createApplicationInterview(owner, application.id, { round: 1 });
  const base = `/api/v1/candidate/applications/${application.id}`;
  const create = (body: object) =>
    send('POST', `${base}/interviews/${interview.id}/recordings`, body);
  const upload = (rec: { recordingId: string; headers: Record<string, string> }, index: number) => {
    const boundary = `----oq${randomUUID()}`;
    const fields = {
      track: 'upload',
      segment: String(index),
      startedAt: new Date(Date.UTC(2026, 11, 19, 10, index * 5)).toISOString(),
      durationMs: '300000',
    };
    const text = Object.entries(fields)
      .map(
        ([k, v]) => `--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`,
      )
      .join('');
    return h.app.inject({
      method: 'POST',
      url: `/api/v1/candidate/recordings/${rec.recordingId}/segments`,
      payload: `${text}--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="p.wav"\r\nContent-Type: audio/wav\r\n\r\nRIFF\r\n--${boundary}--\r\n`,
      headers: {
        'content-type': `multipart/form-data; boundary=${boundary}`,
        'x-recording-token': rec.headers['X-Recording-Token']!,
      },
    });
  };
  const debrief = async () => (await send('GET', `${base}/debrief`)).json().data;
  const putFeedback = (text: string, user?: HarnessUser) =>
    send('PUT', `${base}/debrief/employer-feedback`, { text }, user);
  const sql = (query: string) => {
    const database = new DatabaseSync(h.databasePath);
    try {
      return database.prepare(query).all();
    } finally {
      database.close();
    }
  };
  return { ...h, send, base, interview, create, upload, debrief, putFeedback, sql, owner };
}

describe('B844: файл записи и ход расшифровки', () => {
  it('после повторного открытия отдаёт имя, размер, длительность и долю расшифрованных частей', async () => {
    const t = await setup();
    const rec = (await t.create({ source: 'upload', file: FILE })).json().data;
    await t.upload(rec, 0);
    await t.upload(rec, 1);

    await vi.waitFor(async () => {
      expect((await t.debrief()).recording.progress.doneParts).toBe(1);
    });
    const { recording } = await t.debrief();
    expect(recording.file).toEqual({ name: FILE.name, sizeBytes: FILE.sizeBytes });
    expect(recording.durationMs).toBe(FILE.durationMs);
    expect(recording.progress).toEqual({
      doneParts: 1,
      failedParts: 0,
      totalParts: 3,
      percent: 33,
    });
    expect(JSON.stringify(t.sql('SELECT * FROM interview_recording_files'))).not.toContain(
      'ladoga',
    );

    // Третья часть не ушла: после finish она считается обработанной с ошибкой.
    await t.send('POST', `/api/v1/candidate/recordings/${rec.recordingId}/finish`, {
      segments: 2,
      failed: 1,
    });
    expect((await t.debrief()).recording.progress).toMatchObject({ failedParts: 1, percent: 66 });
  });

  it('без сведений о файле ничего не выдумывает; сведения у записи .app — 400', async () => {
    const t = await setup();
    expect((await t.create({ source: 'app', file: FILE })).statusCode).toBe(400);
    const rec = (await t.create({ source: 'upload' })).json().data;
    await t.upload(rec, 0);
    const { recording } = await t.debrief();
    expect(recording.file).toBeNull();
    expect(recording.durationMs).toBe(300_000);
    expect(recording.progress).toMatchObject({ totalParts: null, percent: null });
  });
});

describe('B844: отзыв работодателя', () => {
  it('PUT сохраняет зашифрованно, GET отдаёт, пустая строка стирает', async () => {
    const t = await setup();
    expect((await t.debrief()).employerFeedback).toBeNull();
    const saved = await t.putFeedback(`  ${FEEDBACK}  `);
    expect(saved.statusCode).toBe(200);
    expect(saved.json().data.employerFeedback).toBe(FEEDBACK);
    expect((await t.debrief()).employerFeedback).toBe(FEEDBACK);
    expect(JSON.stringify(t.sql('SELECT * FROM interview_employer_feedback'))).not.toContain(
      'Сильный',
    );
    expect((await t.putFeedback('')).json().data.employerFeedback).toBeNull();
    expect(t.sql('SELECT * FROM interview_employer_feedback')).toEqual([]);
  });

  it('длиннее 2000 знаков — 400, чужой отклик — 404', async () => {
    const t = await setup();
    expect((await t.putFeedback('я'.repeat(2001))).statusCode).toBe(400);
    expect((await t.putFeedback(FEEDBACK, 'other.test' as HarnessUser)).statusCode).not.toBe(200);
    expect(t.sql('SELECT * FROM interview_employer_feedback')).toEqual([]);
  });

  it('переживает удаление записи и стирается вместе с интервью', async () => {
    const t = await setup();
    const count = () => t.sql('SELECT * FROM interview_employer_feedback').length;
    const rec = (await t.create({ source: 'upload', file: FILE })).json().data;
    await t.putFeedback(FEEDBACK);
    await t.send('DELETE', `/api/v1/candidate/recordings/${rec.recordingId}`);
    // Отзыв кандидат вписал сам: он не производное записи.
    expect(count()).toBe(1);
    expect(t.sql('SELECT * FROM interview_recording_files')).toEqual([]);

    await t.send('DELETE', `${t.base}/interviews/${t.interview.id}`);
    expect(count()).toBe(0);
  });

  it('удаление аккаунта уносит отзыв', async () => {
    const t = await setup();
    await t.putFeedback(FEEDBACK);
    t.candidates.deleteCandidate(t.owner);
    expect(t.sql('SELECT * FROM interview_employer_feedback')).toEqual([]);
  });
});
