import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import {
  CAPABILITY_CONSENT_CURRENT_VERSION,
  type CandidateCapability,
  DEFAULT_ON_CAPABILITIES,
  isCandidateCapability,
} from '../../src/features/legal/capabilityConsents';
import { applySqliteBusyTimeout } from '../data/sqliteBusyTimeout';

export interface CapabilityConsentRecord {
  readonly id: string;
  readonly userId: string;
  readonly capability: CandidateCapability;
  readonly versionId: string;
  readonly grantedAt: string;
  readonly revokedAt: string | null;
}

interface CapabilityConsentRow {
  id: string;
  user_id: string;
  capability: string;
  version_id: string;
  granted_at: string;
  revoked_at: string | null;
}

export const CAPABILITY_CONSENTS_SCHEMA = `
CREATE TABLE IF NOT EXISTS candidate_capability_consents (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  capability TEXT NOT NULL,
  version_id TEXT NOT NULL,
  granted_at TEXT NOT NULL,
  revoked_at TEXT
) STRICT;
CREATE INDEX IF NOT EXISTS idx_capability_consents_user_cap
  ON candidate_capability_consents (user_id, capability);
`;

export function ensureCapabilityConsentsSchema(database: DatabaseSync): void {
  database.exec(CAPABILITY_CONSENTS_SCHEMA);
}

/** Строка с неизвестной возможностью (другая версия кода) не выдаётся за другую. */
function mapRow(row: CapabilityConsentRow): CapabilityConsentRecord | null {
  const cap = row.capability;
  if (!isCandidateCapability(cap)) return null;
  return {
    id: row.id,
    userId: row.user_id,
    capability: cap,
    versionId: row.version_id,
    grantedAt: row.granted_at,
    revokedAt: row.revoked_at,
  };
}

export function recordCapabilityConsent(
  database: DatabaseSync,
  input: {
    userId: string;
    capability: CandidateCapability;
    versionId: string;
    grantedAt?: string;
  },
): CapabilityConsentRecord {
  ensureCapabilityConsentsSchema(database);
  const active = getActiveCapabilityConsent(database, input.userId, input.capability);
  if (active && active.versionId === input.versionId) {
    return active;
  }
  const now = input.grantedAt ?? new Date().toISOString();
  if (active) {
    database
      .prepare('UPDATE candidate_capability_consents SET revoked_at = ? WHERE id = ?')
      .run(now, active.id);
  }
  const id = randomUUID();
  database
    .prepare(
      `INSERT INTO candidate_capability_consents
         (id, user_id, capability, version_id, granted_at, revoked_at)
       VALUES (?, ?, ?, ?, ?, NULL)`,
    )
    .run(id, input.userId, input.capability, input.versionId, now);
  return {
    id,
    userId: input.userId,
    capability: input.capability,
    versionId: input.versionId,
    grantedAt: now,
    revokedAt: null,
  };
}

/** Выключили то, что работало без записи: сам отказ и становится записью. */
function recordOptOut(
  database: DatabaseSync,
  userId: string,
  capability: CandidateCapability,
  at = new Date().toISOString(),
): CapabilityConsentRecord | null {
  if (!DEFAULT_ON_CAPABILITIES.includes(capability)) return null;
  if (listCapabilityConsents(database, userId, capability).length > 0) return null;
  const versionId = CAPABILITY_CONSENT_CURRENT_VERSION[capability];
  const id = randomUUID();
  database
    .prepare(
      `INSERT INTO candidate_capability_consents
         (id, user_id, capability, version_id, granted_at, revoked_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(id, userId, capability, versionId, at, at);
  return { id, userId, capability, versionId, grantedAt: at, revokedAt: at };
}

/**
 * Кандидаты, отозвавшие хоть одно из согласий и не давшие его снова. Запись лежит под id
 * пользователя; `candidateId` сужает выборку до одного кандидата.
 */
export function optedOutCandidates(
  database: DatabaseSync,
  capabilities: readonly CandidateCapability[],
  candidateId: string | null = null,
): readonly string[] {
  const hasUsers = tableExists(database, 'users');
  const owner = hasUsers ? 'COALESCE(u.candidate_id, c.user_id)' : 'c.user_id';
  const rows = database
    .prepare(
      `SELECT DISTINCT ${owner} AS candidate_id
         FROM candidate_capability_consents c
         ${hasUsers ? 'LEFT JOIN users u ON u.id = c.user_id' : ''}
        WHERE c.capability IN (SELECT value FROM json_each(?1))
          AND c.revoked_at IS NOT NULL
          AND (?2 IS NULL OR ${owner} = ?2)
          AND NOT EXISTS (
            SELECT 1 FROM candidate_capability_consents a
             WHERE a.user_id = c.user_id AND a.capability = c.capability AND a.revoked_at IS NULL)`,
    )
    .all(JSON.stringify(capabilities), candidateId) as unknown as Array<{ candidate_id: string }>;
  return rows.map((row) => row.candidate_id);
}

export function revokeCapabilityConsent(
  database: DatabaseSync,
  userId: string,
  capability: CandidateCapability,
  revokedAt?: string,
): CapabilityConsentRecord | null {
  ensureCapabilityConsentsSchema(database);
  const active = getActiveCapabilityConsent(database, userId, capability);
  if (!active) {
    return recordOptOut(database, userId, capability, revokedAt);
  }
  const stamp = revokedAt ?? new Date().toISOString();
  database
    .prepare('UPDATE candidate_capability_consents SET revoked_at = ? WHERE id = ?')
    .run(stamp, active.id);
  return {
    ...active,
    revokedAt: stamp,
  };
}

export function getActiveCapabilityConsent(
  database: DatabaseSync,
  userId: string,
  capability: CandidateCapability,
): CapabilityConsentRecord | null {
  ensureCapabilityConsentsSchema(database);
  const row = database
    .prepare(
      `SELECT id, user_id, capability, version_id, granted_at, revoked_at
         FROM candidate_capability_consents
        WHERE user_id = ? AND capability = ? AND revoked_at IS NULL`,
    )
    .get(userId, capability) as unknown as CapabilityConsentRow | undefined;
  return row ? mapRow(row) : null;
}

export function listCapabilityConsents(
  database: DatabaseSync,
  userId: string,
  capability?: CandidateCapability,
): readonly CapabilityConsentRecord[] {
  ensureCapabilityConsentsSchema(database);
  if (capability) {
    const rows = database
      .prepare(
        `SELECT id, user_id, capability, version_id, granted_at, revoked_at
           FROM candidate_capability_consents
          WHERE user_id = ? AND capability = ?
          ORDER BY granted_at ASC`,
      )
      .all(userId, capability) as unknown as readonly CapabilityConsentRow[];
    return rows.map(mapRow).filter((record): record is CapabilityConsentRecord => record !== null);
  }
  const rows = database
    .prepare(
      `SELECT id, user_id, capability, version_id, granted_at, revoked_at
         FROM candidate_capability_consents
        WHERE user_id = ?
        ORDER BY granted_at ASC`,
    )
    .all(userId) as unknown as readonly CapabilityConsentRow[];
  return rows.map(mapRow).filter((record): record is CapabilityConsentRecord => record !== null);
}

export function deleteCapabilityConsentsForUser(database: DatabaseSync, userId: string): number {
  ensureCapabilityConsentsSchema(database);
  const result = database
    .prepare('DELETE FROM candidate_capability_consents WHERE user_id = ?')
    .run(userId);
  return Number(result.changes);
}

function tableExists(database: DatabaseSync, name: string): boolean {
  return database.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name) !== undefined;
}

function hasCandidateConsentVersion(
  database: DatabaseSync,
  candidateId: string,
  capability: CandidateCapability,
  versionId: string | null,
): boolean {
  const owner = tableExists(database, 'users')
    ? '(user_id = ?1 OR user_id IN (SELECT id FROM users WHERE candidate_id = ?1))'
    : 'user_id = ?1';
  return (
    database
      .prepare(
        `SELECT 1 FROM candidate_capability_consents
          WHERE ${owner} AND capability = ?2 AND (?3 IS NULL OR version_id = ?3) AND revoked_at IS NULL LIMIT 1`,
      )
      .get(candidateId, capability, versionId) !== undefined
  );
}

/** Самоудаление: у кандидата есть строка в users; запись под id кандидата тоже уходит. */
export function deleteCapabilityConsentsForCandidate(
  database: DatabaseSync,
  candidateId: string,
): number {
  ensureCapabilityConsentsSchema(database);
  const hasUsers = database
    .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'users'")
    .get() !== undefined;
  if (!hasUsers) return deleteCapabilityConsentsForUser(database, candidateId);
  const result = database
    .prepare(
      `DELETE FROM candidate_capability_consents
        WHERE user_id = ? OR user_id IN (SELECT id FROM users WHERE candidate_id = ?)`,
    )
    .run(candidateId, candidateId);
  return Number(result.changes);
}

export function purgeExpiredCapabilityConsents(
  database: DatabaseSync,
  cutoffIso: string,
  limit = 500,
): number {
  ensureCapabilityConsentsSchema(database);
  const result = database
    .prepare(
      `DELETE FROM candidate_capability_consents
        WHERE id IN (
          SELECT id FROM candidate_capability_consents
           WHERE revoked_at IS NOT NULL
             AND revoked_at < ?
             AND capability NOT IN (SELECT value FROM json_each(?))
           LIMIT ?
        )`,
    )
    .run(cutoffIso, JSON.stringify(DEFAULT_ON_CAPABILITIES), limit);
  return Number(result.changes);
}

export class SqliteCapabilityConsentStore {
  private readonly database: DatabaseSync;
  private readonly ownsDatabase: boolean;

  constructor(options: DatabaseSync | { databasePath: string }) {
    if (options instanceof DatabaseSync) {
      this.database = options;
      this.ownsDatabase = false;
    } else {
      this.database = new DatabaseSync(options.databasePath);
      this.database.exec('PRAGMA journal_mode = WAL;');
      applySqliteBusyTimeout(this.database);
      this.ownsDatabase = true;
    }
    ensureCapabilityConsentsSchema(this.database);
  }

  getDatabase(): DatabaseSync {
    return this.database;
  }

  recordConsent(input: {
    userId: string;
    capability: CandidateCapability;
    versionId: string;
    grantedAt?: string;
  }): CapabilityConsentRecord {
    return recordCapabilityConsent(this.database, input);
  }

  revokeConsent(
    userId: string,
    capability: CandidateCapability,
    revokedAt?: string,
  ): CapabilityConsentRecord | null {
    return revokeCapabilityConsent(this.database, userId, capability, revokedAt);
  }

  getActiveConsent(userId: string, capability: CandidateCapability): CapabilityConsentRecord | null {
    return getActiveCapabilityConsent(this.database, userId, capability);
  }

  /** Действующее согласие кандидата в этой версии (`null` — в любой); запись лежит под id его пользователя. */
  hasConsentVersion(candidateId: string, capability: CandidateCapability, versionId: string | null): boolean {
    return hasCandidateConsentVersion(this.database, candidateId, capability, versionId);
  }

  isOptedOut(candidateId: string, capability: CandidateCapability): boolean {
    return optedOutCandidates(this.database, [capability], candidateId).length > 0;
  }

  optedOutCandidates(capabilities: readonly CandidateCapability[]): readonly string[] {
    return optedOutCandidates(this.database, capabilities);
  }

  listConsents(userId: string, capability?: CandidateCapability): readonly CapabilityConsentRecord[] {
    return listCapabilityConsents(this.database, userId, capability);
  }

  deleteForCandidate(candidateId: string): number {
    return deleteCapabilityConsentsForCandidate(this.database, candidateId);
  }

  deleteForUser(userId: string): number {
    return deleteCapabilityConsentsForUser(this.database, userId);
  }

  purgeExpired(cutoffIso: string, limit = 500): number {
    return purgeExpiredCapabilityConsents(this.database, cutoffIso, limit);
  }

  close(): void {
    if (this.ownsDatabase) {
      try {
        this.database.close();
      } catch {
        // Ignore if database is already closed
      }
    }
  }
}
