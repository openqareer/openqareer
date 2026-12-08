import {
  ensureAppPreferencesSchema,
  readLinkedInImportPreference,
} from '../../candidate/sqliteAppPreferencesStore';
import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type {
  ImportedResumeEvidence,
  NativeSourceReceiptInput,
  StoredNativeSourceConnection,
} from '../candidateStore';
import type { SealedText } from '../sealedText';
import { addLateColumns } from '../sqliteLateColumn';
import type { StoreContext } from './shared';

interface SourceConnectionRow {
  id: string;
  candidate_id: string;
  platform: NativeSourceReceiptInput['platform'];
  access_mode: NativeSourceReceiptInput['accessMode'];
  receipt_cipher: string;
  import_digest: string;
  connected_at: string;
  last_imported_at: string;
  import_profile: number;
}

interface StoredReceipt {
  sourceUrl: string;
  capturedAt: string;
  sourceMessageId: string;
  memoryIds: string[];
  factCount: number;
}

const SELECT_COLUMNS = `id, candidate_id, platform, access_mode, receipt_cipher,
  import_digest, connected_at, last_imported_at, import_profile`;

export class SourceConnectionController {
  private readonly database: DatabaseSync;
  private readonly sealedText: SealedText;

  constructor(context: StoreContext) {
    this.database = context.database;
    this.sealedText = context.sealedText;
    // B843: additive column; existing connections keep importing (a few thousand rows).
    addLateColumns(this.database, 'candidate_source_connections', [
      ['import_profile', 'INTEGER NOT NULL DEFAULT 1'],
    ]);
    ensureAppPreferencesSchema(this.database);
  }

  /** Переключатель подключения; до первого подключения LinkedIn — выбор кандидата. */
  importProfile(candidateId: string, platform: NativeSourceReceiptInput['platform']): boolean {
    const existing = this.list(candidateId).find((connection) => connection.platform === platform);
    if (existing) return existing.importProfile;
    return platform !== 'linkedin' || readLinkedInImportPreference(this.database, candidateId);
  }

  setImportProfile(
    candidateId: string,
    platform: NativeSourceReceiptInput['platform'],
    enabled: boolean,
  ): boolean {
    return (
      this.database
        .prepare(
          `UPDATE candidate_source_connections SET import_profile = ?, updated_at = ?
           WHERE candidate_id = ? AND platform = ?`,
        )
        .run(enabled ? 1 : 0, new Date().toISOString(), candidateId, platform).changes === 1
    );
  }

  findByDigest(
    candidateId: string,
    platform: NativeSourceReceiptInput['platform'],
    importDigest: string,
  ): StoredNativeSourceConnection | null {
    const row = this.database
      .prepare(
        `SELECT ${SELECT_COLUMNS}
         FROM candidate_source_connections
         WHERE candidate_id = ? AND platform = ? AND import_digest = ?`,
      )
      .get(candidateId, platform, importDigest) as SourceConnectionRow | undefined;
    return row ? this.fromRow(row) : null;
  }

  list(candidateId: string): StoredNativeSourceConnection[] {
    const rows = this.database
      .prepare(
        `SELECT ${SELECT_COLUMNS}
         FROM candidate_source_connections
         WHERE candidate_id = ? ORDER BY platform`,
      )
      .all(candidateId) as unknown as SourceConnectionRow[];
    return rows.map((row) => this.fromRow(row));
  }

  delete(
    candidateId: string,
    platform: NativeSourceReceiptInput['platform'],
  ): boolean {
    return (
      this.database
        .prepare(
          `DELETE FROM candidate_source_connections
           WHERE candidate_id = ? AND platform = ?`,
        )
        .run(candidateId, platform).changes === 1
    );
  }

  upsert(
    candidateId: string,
    input: NativeSourceReceiptInput,
    evidence: ImportedResumeEvidence,
  ): StoredNativeSourceConnection {
    validateSourceReceipt(input);
    const existing = this.list(candidateId).find(
      (connection) => connection.platform === input.platform,
    );
    const now = new Date().toISOString();
    const id = existing?.id ?? randomUUID();
    const connectedAt = existing?.connectedAt ?? now;
    const importProfile = this.importProfile(candidateId, input.platform);
    const receipt: StoredReceipt = {
      sourceUrl: input.sourceUrl,
      capturedAt: input.capturedAt,
      sourceMessageId: evidence.messageId,
      memoryIds: [...evidence.memoryIds],
      factCount: evidence.memoryIds.length,
    };
    this.persist({
      id,
      candidateId,
      input,
      evidence,
      receipt,
      connectedAt,
      now,
      importProfile,
    });
    return {
      id,
      candidateId,
      platform: input.platform,
      accessMode: input.accessMode,
      connectedAt,
      lastImportedAt: now,
      importProfile,
      receipt,
    };
  }

  /**
   * Keeps the connection but drops its claim on profile facts: the profile now
   * comes from another platform (one import source per profile, 23.10.2026).
   */
  releaseFacts(candidateId: string, platform: NativeSourceReceiptInput['platform']): void {
    const row = this.database
      .prepare(
        `SELECT ${SELECT_COLUMNS}
         FROM candidate_source_connections
         WHERE candidate_id = ? AND platform = ?`,
      )
      .get(candidateId, platform) as SourceConnectionRow | undefined;
    if (!row) return;
    const { receipt } = this.fromRow(row);
    const released: StoredReceipt = { ...receipt, memoryIds: [], factCount: 0 };
    this.database
      .prepare(
        `UPDATE candidate_source_connections
         SET receipt_cipher = ?, updated_at = ?
         WHERE candidate_id = ? AND platform = ?`,
      )
      .run(
        this.sealedText.seal(JSON.stringify(released), associatedData(candidateId, platform)),
        new Date().toISOString(),
        candidateId,
        platform,
      );
  }

  private persist(context: {
    id: string;
    candidateId: string;
    input: NativeSourceReceiptInput;
    evidence: ImportedResumeEvidence;
    receipt: StoredReceipt;
    connectedAt: string;
    now: string;
    importProfile: boolean;
  }): void {
    this.database
      .prepare(
        `INSERT INTO candidate_source_connections
          (id, candidate_id, platform, access_mode, source_message_id,
           receipt_cipher, import_digest, connected_at, last_imported_at, updated_at,
           import_profile)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(candidate_id, platform) DO UPDATE SET
           id = excluded.id,
           access_mode = excluded.access_mode,
           source_message_id = excluded.source_message_id,
           receipt_cipher = excluded.receipt_cipher,
           import_digest = excluded.import_digest,
           last_imported_at = excluded.last_imported_at,
           updated_at = excluded.updated_at`,
      )
      .run(
        context.id,
        context.candidateId,
        context.input.platform,
        context.input.accessMode,
        context.evidence.messageId,
        this.sealedText.seal(
          JSON.stringify(context.receipt),
          associatedData(context.candidateId, context.input.platform),
        ),
        context.input.importDigest,
        context.connectedAt,
        context.now,
        context.now,
        context.importProfile ? 1 : 0,
      );
  }

  private fromRow(row: SourceConnectionRow): StoredNativeSourceConnection {
    const receipt = JSON.parse(
      this.sealedText.open(
        row.receipt_cipher,
        associatedData(row.candidate_id, row.platform),
      ),
    ) as StoredReceipt;
    return {
      id: row.id,
      candidateId: row.candidate_id,
      platform: row.platform,
      accessMode: row.access_mode,
      connectedAt: row.connected_at,
      lastImportedAt: row.last_imported_at,
      importProfile: row.import_profile !== 0,
      receipt,
    };
  }
}

function validateSourceReceipt(input: NativeSourceReceiptInput): void {
  if (!/^[a-f0-9]{64}$/u.test(input.importDigest)) {
    throw new Error('native source import digest is invalid');
  }
  const capturedAt = Date.parse(input.capturedAt);
  if (!Number.isFinite(capturedAt)) {
    throw new Error('native source capturedAt is invalid');
  }
  const url = new URL(input.sourceUrl);
  if (
    input.platform === 'hh' &&
    (url.protocol !== 'https:' || url.hostname !== 'hh.ru' || !url.pathname.startsWith('/resume/'))
  ) {
    throw new Error('native hh source URL is invalid');
  }
  if (
    input.platform === 'linkedin' &&
    (url.protocol !== 'https:' ||
      !(
        url.hostname === 'linkedin.com' ||
        url.hostname.endsWith('.linkedin.com') ||
        url.hostname === 'linkedin.cn' ||
        url.hostname.endsWith('.linkedin.cn')
      ) ||
      !/^\/in\/[^/]{2,200}\/?$/u.test(url.pathname))
  ) {
    throw new Error('native LinkedIn source URL is invalid');
  }
}

function associatedData(
  candidateId: string,
  platform: NativeSourceReceiptInput['platform'],
): string {
  return `candidate:${candidateId}:native-source:${platform}:receipt`;
}
