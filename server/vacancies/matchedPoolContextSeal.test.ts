import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { SealedMatchedSnapshotStore } from '../data/sealedMatchedSnapshotStore';
import { SealedText } from '../data/sealedText';
import {
  preloadMatchedSnapshots,
  readMatchedSnapshot,
  setMatchedSnapshotStore,
} from './matchedPoolContext';
import type { RouteDeps } from '../routes/deps';
import type { MatchedVacancyItem } from './multiSourceVacancyEngine';

/** B770: the sealed text is one item per line, read back in slices; an old one-line seal still reads. */
describe('the stored matched snapshot text', () => {
  const item = (id: string, title = id) =>
    ({ cluster: { id, title } }) as unknown as MatchedVacancyItem;
  const engineOf = (items: MatchedVacancyItem[]) =>
    ({ getMatchedVacanciesAsync: async () => items }) as unknown as RouteDeps['multiSourceEngine'];

  function memorySeal() {
    const rows = new Map<string, { builtAt: number; text: string }>();
    return {
      rows,
      seal: {
        read: (c: string, p: string) => rows.get(`${c} ${p}`) ?? null,
        readAsync: async (c: string, p: string) => rows.get(`${c} ${p}`) ?? null,
        write: async (c: string, p: string, builtAt: number, text: string) => {
          rows.set(`${c} ${p}`, { builtAt, text });
        },
        delete: () => undefined,
        keys: (c: string) =>
          [...rows.keys()]
            .filter((key) => key.startsWith(`${c} `))
            .map((key) => key.split(' ')[1]!),
      },
    };
  }

  it('round-trips items whose text holds newlines, commas and brackets', async () => {
    const items = [item('a', 'Директор,\nпо ИТ'), item('b', '],\n['), item('c')];
    const { rows, seal } = memorySeal();
    const writer = engineOf(items);
    setMatchedSnapshotStore(writer, seal);
    await readMatchedSnapshot(writer, 'one', ['skill'], [], undefined);
    await new Promise((resolve) => setTimeout(resolve, 20));
    const [row] = [...rows.values()];
    expect(row?.text.split('\n')).toHaveLength(items.length);

    const reader = engineOf([]);
    setMatchedSnapshotStore(reader, seal);
    expect(await preloadMatchedSnapshots(reader, ['one'])).toBe(1);
    const back = await readMatchedSnapshot(reader, 'one', ['skill'], [], undefined);
    expect(back).toEqual(items);
  });

  it('reads an old one-line seal and an empty one', async () => {
    const { rows, seal } = memorySeal();
    rows.set('one old', { builtAt: 5, text: JSON.stringify([item('a'), item('b')]) });
    rows.set('one empty', { builtAt: 5, text: '[]' });
    const reader = engineOf([]);
    setMatchedSnapshotStore(reader, seal);
    expect(await preloadMatchedSnapshots(reader, ['one'])).toBe(2);
  });

  it('loads through the real sealed store, whose methods need their own `this`', async () => {
    const database = new DatabaseSync(':memory:');
    database.exec(
      'PRAGMA foreign_keys = ON; CREATE TABLE candidates (id TEXT PRIMARY KEY) STRICT;',
    );
    database.prepare('INSERT INTO candidates (id) VALUES (?)').run('one');
    const sealed = new SealedMatchedSnapshotStore(database, new SealedText(Buffer.alloc(32, 7)));
    const items = [item('a'), item('b')];
    const writer = engineOf(items);
    setMatchedSnapshotStore(writer, sealed);
    await readMatchedSnapshot(writer, 'one', ['skill'], [], undefined);
    await new Promise((resolve) => setTimeout(resolve, 50));

    const reader = engineOf([]);
    setMatchedSnapshotStore(reader, sealed);
    expect(await preloadMatchedSnapshots(reader, ['one'])).toBe(1);
    expect(await readMatchedSnapshot(reader, 'one', ['skill'], [], undefined)).toEqual(items);
    database.close();
  });
});
