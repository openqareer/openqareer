import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { readMarketDashboardExtras } from './marketReport';

const SNAPSHOTS = 30;

function databaseWithSnapshots(): DatabaseSync {
  const database = new DatabaseSync(':memory:');
  database.exec(
    'CREATE TABLE salary_market_snapshots (role TEXT PRIMARY KEY, payload TEXT NOT NULL) STRICT',
  );
  const insert = database.prepare('INSERT INTO salary_market_snapshots VALUES (?, ?)');
  for (let n = 0; n < SNAPSHOTS; n += 1) {
    const skills = [
      { name: 'SQL', count: 2 },
      { name: `Skill ${n % 3}`, count: 1 },
    ];
    insert.run(`role-${n}`, JSON.stringify({ skills }));
  }
  return database;
}

describe('readMarketDashboardExtras (B840)', () => {
  it('разбирает снимки навыков по одному за такт: очередь событий успевает между ними', async () => {
    const database = databaseWithSnapshots();
    let turns = 0;
    let running = true;
    // Таймеры в быстром цикле не успевают: считаем такты самой очереди (setImmediate).
    const tick = (): void => {
      if (!running) return;
      turns += 1;
      setImmediate(tick);
    };
    setImmediate(tick);
    const extras = await readMarketDashboardExtras(database);
    running = false;

    expect(extras?.topSkills[0]).toEqual({ name: 'SQL', mentions: SNAPSHOTS * 2 });
    expect(turns).toBeGreaterThanOrEqual(10);
  });

  it('читает те же 30 снимков, что и раньше, и пропускает битый', async () => {
    const database = databaseWithSnapshots();
    database
      .prepare('UPDATE salary_market_snapshots SET payload = ? WHERE role = ?')
      .run('{', 'role-0');

    const extras = await readMarketDashboardExtras(database);

    expect(extras?.topSkills[0]).toEqual({ name: 'SQL', mentions: (SNAPSHOTS - 1) * 2 });
  });
});
