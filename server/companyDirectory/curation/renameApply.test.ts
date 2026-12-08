import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { applyCurationLayer } from './curationSchema';
import { enqueueRename, renameProgress, renameStep } from './renameApply';
import { PLACEMENT_TABLES } from '../placement/placementSchema';
import { COMPANY_DIRECTORY_MIGRATION } from '../../data/companyDirectorySchema';

/**
 * B761 (prod 08.12): 6 285 renames queued after a name clean-up, and each of them walked all
 * 2.1 million clusters on its own. The queue now shares one walk.
 */
const CLUSTERS = 9_000;

function setup(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec(COMPANY_DIRECTORY_MIGRATION);
  db.exec('ALTER TABLE company_directory ADD COLUMN evidence TEXT');
  db.exec(PLACEMENT_TABLES);
  db.exec(`CREATE TABLE vacancy_pool (id TEXT PRIMARY KEY, source_id TEXT NOT NULL, payload TEXT NOT NULL);
    CREATE TABLE vacancy_pool_index (id TEXT PRIMARY KEY, search_text TEXT NOT NULL DEFAULT '');
    CREATE TABLE vacancy_clusters (id TEXT PRIMARY KEY, company TEXT NOT NULL, cluster_json TEXT NOT NULL);
    CREATE TABLE catalog_entries (cluster_id TEXT PRIMARY KEY, company TEXT NOT NULL);`);
  applyCurationLayer(db);
  return db;
}

function addCluster(db: DatabaseSync, id: string, company: string, json?: string): void {
  db.prepare('INSERT INTO vacancy_clusters (id, company, cluster_json) VALUES (?, ?, ?)').run(
    id,
    company,
    json ?? JSON.stringify({ canonicalCompany: company, sources: [{ company }] }),
  );
  db.prepare('INSERT INTO catalog_entries VALUES (?, ?)').run(id, company);
}

function fill(db: DatabaseSync, names: readonly string[]): void {
  db.exec('BEGIN');
  for (let i = 0; i < CLUSTERS; i += 1) {
    addCluster(db, `c${i}`, i % 100 === 0 ? names[(i / 100) % names.length]! : 'Other Ltd');
  }
  db.exec('COMMIT');
}

function drain(db: DatabaseSync): number {
  let steps = 0;
  while (!renameStep(db).done) {
    steps += 1;
    if (steps > 10_000) throw new Error('rename queue never ends');
  }
  return steps;
}

const companies = (db: DatabaseSync) =>
  db.prepare('SELECT id, company, cluster_json FROM vacancy_clusters ORDER BY id').all();

describe('shared cluster walk of queued renames (B761)', () => {
  const names = Array.from({ length: 30 }, (_, index) => `Firm ${index}`);

  it('needs one walk for the whole queue, not one per job', () => {
    const db = setup();
    fill(db, names);
    names.forEach((name, index) => enqueueRename(db, `key${index}`, name, `${name} Group`, 1));

    const steps = drain(db);

    // 30 pool portions, then the walk: 3 windows of 4000 plus the extra ones the 40-row cap makes.
    expect(steps).toBeLessThan(30 + 8);
    expect(
      db
        .prepare("SELECT count(*) AS n FROM vacancy_clusters WHERE company LIKE 'Firm % Group'")
        .get(),
    ).toEqual({ n: 90 });
    expect(db.prepare('SELECT DISTINCT status FROM company_rename_job').all()).toEqual([
      { status: 'done' },
    ]);
    expect(renameProgress(db, 'key0')).toMatchObject({ status: 'done', rowsDone: 3 });
    expect(db.prepare("SELECT company FROM catalog_entries WHERE cluster_id = 'c0'").get()).toEqual(
      {
        company: 'Firm 0 Group',
      },
    );
  });

  it('gives what the jobs would give one after another: chains and a shared old name', () => {
    const jobs = [
      ['a', 'Alpha', 'Beta'],
      ['b', 'Beta', 'Gamma'],
      ['c', 'Delta', 'First'],
      ['d', 'Delta', 'Second'],
      ['e', 'Gamma Careers', 'Never'],
    ] as const;
    const build = () => {
      const db = setup();
      for (const [index, name] of ['Alpha', 'alpha careers', 'Beta', 'Delta', 'Gamma'].entries()) {
        addCluster(db, `c${index}`, name);
      }
      return db;
    };
    const oneByOne = build();
    for (const [key, from, to] of jobs) {
      enqueueRename(oneByOne, key, from, to, 1);
      drain(oneByOne);
    }
    const together = build();
    for (const [key, from, to] of jobs) enqueueRename(together, key, from, to, 1);
    drain(together);

    expect(companies(together)).toEqual(companies(oneByOne));
  });

  it('lets a job that is already half way keep its place', () => {
    const db = setup();
    fill(db, ['Old', 'Late']);
    enqueueRename(db, 'late', 'Late', 'Later', 1);
    db.exec(
      "UPDATE company_rename_job SET phase = 'clusters', status = 'running', cluster_cursor = 5000",
    );
    enqueueRename(db, 'old', 'Old', 'New', 2);

    drain(db);

    const left = (name: string, from: number, to: number) =>
      (
        db
          .prepare(
            'SELECT count(*) AS n FROM vacancy_clusters WHERE company = ? AND rowid > ? AND rowid <= ?',
          )
          .get(name, from, to) as { n: number }
      ).n;
    expect(left('Old', 0, CLUSTERS)).toBe(0);
    expect(left('Late', 5000, CLUSTERS)).toBe(0);
    // Below its saved position the job does not walk again.
    expect(left('Late', 0, 5000)).toBeGreaterThan(0);
  });

  it('a broken cluster is left as it is and does not fail the queue', () => {
    const db = setup();
    addCluster(db, 'bad', 'Alpha', '{broken');
    addCluster(db, 'bad-shape', 'Alpha', 'null');
    addCluster(db, 'good', 'Alpha');
    enqueueRename(db, 'a', 'Alpha', 'Beta', 1);

    drain(db);

    expect(db.prepare('SELECT id, company FROM vacancy_clusters ORDER BY id').all()).toEqual([
      { id: 'bad', company: 'Alpha' },
      { id: 'bad-shape', company: 'Alpha' },
      { id: 'good', company: 'Beta' },
    ]);
    expect(renameProgress(db, 'a')).toMatchObject({ status: 'done' });
  });
});
