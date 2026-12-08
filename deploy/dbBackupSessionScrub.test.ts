import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';

const script = readFileSync(new URL('./openqareer-db-backup', import.meta.url), 'utf8');
const prepareCopy = /check_copy\(\) \{[\s\S]*?"\$NODE" -e '\n([\s\S]*?)' "\$copy" "\$pragma"/u.exec(
  script,
)?.[1];

describe('B843: sign-in addresses stay out of database backups', () => {
  it('clears ip in the copy, leaving no bytes behind', () => {
    const directory = mkdtempSync(join(tmpdir(), 'openqareer-backup-scrub-'));
    const copy = join(directory, 'copy.db');
    const database = new DatabaseSync(copy);
    database.exec(
      `CREATE TABLE sessions (token_hash TEXT, ip TEXT);
       INSERT INTO sessions VALUES ('t', '203.0.113.77');`,
    );
    database.close();

    const output = execFileSync(process.execPath, ['-e', prepareCopy!, copy, 'integrity_check'], {
      encoding: 'utf8',
    });

    expect(output.trim()).toBe('ok');
    const bytes = readFileSync(copy);
    expect(bytes.includes('203.0.113.77')).toBe(false);
    rmSync(directory, { recursive: true, force: true });
  });
});
