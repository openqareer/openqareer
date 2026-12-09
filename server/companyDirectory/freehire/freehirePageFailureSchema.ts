import type { DatabaseSync } from 'node:sqlite';

const CREATE_SQL = `CREATE TABLE IF NOT EXISTS freehire_company_page_failures (
  slug TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL CHECK (attempts > 0),
  last_attempt_at TEXT NOT NULL,
  last_error TEXT NOT NULL DEFAULT ''
) STRICT`;

/** Create the current failure table and upgrade the pre-error-message schema in place. */
export function ensureFreehirePageFailureSchema(database: DatabaseSync): void {
  database.exec(CREATE_SQL);
  const columns = database
    .prepare('PRAGMA table_info(freehire_company_page_failures)')
    .all() as Array<{ name: string }>;
  if (!columns.some((column) => column.name === 'last_error')) {
    database.exec(
      "ALTER TABLE freehire_company_page_failures ADD COLUMN last_error TEXT NOT NULL DEFAULT ''",
    );
  }
}
