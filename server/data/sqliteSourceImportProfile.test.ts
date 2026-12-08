import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { createCandidate, createStore, directories, stores } from './sqliteTestHarness';

const receipt = {
  platform: 'hh' as const,
  accessMode: 'native_session_snapshot' as const,
  sourceUrl: 'https://hh.ru/resume/synthetic-source-843',
  capturedAt: '2026-12-08T12:00:00.000Z',
  importDigest: 'b'.repeat(64),
};

function close(store: ReturnType<typeof createStore>) {
  store.close();
  stores.splice(stores.indexOf(store), 1);
}

describe('B843: колонка import_profile', () => {
  it('добавляется в базу без колонки, старые подключения остаются включёнными', () => {
    const directory = mkdtempSync(join(tmpdir(), 'openqareer-import-profile-'));
    directories.push(directory);
    const databasePath = join(directory, 'candidate.db');
    const first = createStore(databasePath);
    const candidate = createCandidate(first);
    first.connectNativeSourceOnly(candidate.id, receipt, 'Подключено: hh.ru');
    close(first);
    const raw = new DatabaseSync(databasePath);
    raw.exec('ALTER TABLE candidate_source_connections DROP COLUMN import_profile');
    raw.close();

    const reopened = createStore(databasePath);
    expect(reopened.listNativeSourceConnections(candidate.id)[0]?.importProfile).toBe(true);
    expect(reopened.setNativeSourceImportProfile(candidate.id, 'hh', false)).toBe(true);
    expect(reopened.setNativeSourceImportProfile(candidate.id, 'linkedin', false)).toBe(false);
    close(reopened);

    const again = createStore(databasePath);
    expect(again.listNativeSourceConnections(candidate.id)[0]?.importProfile).toBe(false);
  });
});
