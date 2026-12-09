import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import {
  isDelivered,
  type ChatMessage,
  type ChatRequestKind,
  type ChatRequestState,
} from '../../shared/applicationChat';
import { SealedText } from '../data/sealedText';
import { applySqliteBusyTimeout } from '../data/sqliteBusyTimeout';

/**
 * B795: просьбы кандидата настольному приложению — отправить ответ или открыть непрочитанное.
 * Ставится только нажатием кандидата, берётся приложением один раз и само не повторяется.
 * Номер строки служит ключом идемпотентности отправки. Текст хранится запечатанным.
 */
export const CHAT_REQUEST_SCHEMA = `
CREATE TABLE IF NOT EXISTS application_chat_requests (
  id TEXT PRIMARY KEY,
  candidate_id TEXT NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
  application_id TEXT NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('reply', 'open')),
  text_cipher TEXT,
  status TEXT NOT NULL CHECK (status IN ('queued', 'taken', 'failed')),
  created_at TEXT NOT NULL,
  changed_at TEXT NOT NULL,
  UNIQUE (candidate_id, application_id, kind)
) STRICT;
`;

/** Взятая просьба без исхода дольше этого считается неудачной: приложение закрыли. */
export const CHAT_REQUEST_STALE_MS = 5 * 60 * 1000;
/** Не взятая за сутки не уходит сама: кандидат нажмёт ещё раз, если это ещё нужно. */
export const CHAT_REQUEST_EXPIRES_MS = 24 * 60 * 60 * 1000;

interface Row {
  id: string;
  candidate_id: string;
  application_id: string;
  kind: ChatRequestKind;
  text_cipher: string | null;
  status: 'queued' | 'taken' | 'failed';
  created_at: string;
  changed_at: string;
}

export interface StoredChatRequest {
  readonly id: string;
  readonly applicationId: string;
  readonly kind: ChatRequestKind;
  readonly text: string;
  readonly state: ChatRequestState;
  readonly createdAt: string;
}

export class SqliteChatRequestRepository {
  private readonly database: DatabaseSync;
  private readonly ownsDatabase: boolean;
  private readonly sealedText: SealedText;

  constructor(
    options: DatabaseSync | { databasePath: string; encryptionKey: Buffer },
    key?: Buffer,
  ) {
    this.ownsDatabase = !(options instanceof DatabaseSync);
    this.database =
      options instanceof DatabaseSync ? options : new DatabaseSync(options.databasePath);
    const encryptionKey = options instanceof DatabaseSync ? key : options.encryptionKey;
    if (!encryptionKey) throw new Error('chat_request_encryption_key_missing');
    this.sealedText = new SealedText(encryptionKey);
    if (this.ownsDatabase) {
      this.database.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
    }
    applySqliteBusyTimeout(this.database);
    this.database.exec(CHAT_REQUEST_SCHEMA);
  }

  close(): void {
    if (this.ownsDatabase) this.database.close();
  }

  private scope(candidateId: string, id: string): string {
    return `chat-request:${candidateId}:${id}`;
  }

  private text(row: Row): string {
    if (!row.text_cipher) return '';
    try {
      return this.sealedText.open(row.text_cipher, this.scope(row.candidate_id, row.id));
    } catch {
      return '';
    }
  }

  private view(row: Row, now: Date): StoredChatRequest {
    const age = (at: string) => now.getTime() - Date.parse(at);
    const stale =
      (row.status === 'taken' && age(row.changed_at) > CHAT_REQUEST_STALE_MS) ||
      (row.status === 'queued' && age(row.created_at) > CHAT_REQUEST_EXPIRES_MS);
    return {
      id: row.id,
      applicationId: row.application_id,
      kind: row.kind,
      text: this.text(row),
      state: row.status === 'failed' || stale ? 'failed' : 'pending',
      createdAt: row.created_at,
    };
  }

  private rows(where: string, ...values: string[]): Row[] {
    return this.database
      .prepare(`SELECT * FROM application_chat_requests WHERE ${where} ORDER BY created_at, id`)
      .all(...values) as unknown as Row[];
  }

  forApplication(candidateId: string, applicationId: string, now: Date): StoredChatRequest[] {
    return this.rows('candidate_id = ? AND application_id = ?', candidateId, applicationId).map(
      (row) => this.view(row, now),
    );
  }

  /** Что приложению ещё предстоит взять. */
  queued(candidateId: string, now: Date): StoredChatRequest[] {
    return this.rows("candidate_id = ? AND status = 'queued'", candidateId)
      .map((row) => this.view(row, now))
      .filter((request) => request.state === 'pending');
  }

  /**
   * Ставит просьбу. Пока прежняя в пути — возвращает `null`. Повтор неудачной с тем же текстом
   * идёт под прежним номером: площадка не создаст второе сообщение.
   */
  enqueue(
    candidateId: string,
    applicationId: string,
    kind: ChatRequestKind,
    text: string,
    now: Date,
  ): StoredChatRequest | null {
    const known = this.forApplication(candidateId, applicationId, now).find(
      (request) => request.kind === kind,
    );
    if (known?.state === 'pending') return null;
    const id = known && known.text === text ? known.id : randomUUID();
    const cipher = text ? this.sealedText.seal(text, this.scope(candidateId, id)) : null;
    const at = now.toISOString();
    this.database
      .prepare(
        `INSERT INTO application_chat_requests
           (id, candidate_id, application_id, kind, text_cipher, status, created_at, changed_at)
         VALUES (?, ?, ?, ?, ?, 'queued', ?, ?)
         ON CONFLICT(candidate_id, application_id, kind) DO UPDATE SET
           id = excluded.id, text_cipher = excluded.text_cipher, status = 'queued',
           created_at = excluded.created_at, changed_at = excluded.changed_at`,
      )
      .run(id, candidateId, applicationId, kind, cipher, at, at);
    return { id, applicationId, kind, text, state: 'pending', createdAt: at };
  }

  /** Берёт просьбу ровно один раз: второе устройство получит `null`. */
  claim(candidateId: string, id: string, now: Date): StoredChatRequest | null {
    const oldest = new Date(now.getTime() - CHAT_REQUEST_EXPIRES_MS).toISOString();
    const taken = this.database
      .prepare(
        `UPDATE application_chat_requests SET status = 'taken', changed_at = ?
         WHERE id = ? AND candidate_id = ? AND status = 'queued' AND created_at > ?`,
      )
      .run(now.toISOString(), id, candidateId, oldest);
    const row = taken.changes === 1 ? this.rows('id = ?', id)[0] : undefined;
    return row ? this.view(row, now) : null;
  }

  /** Приложение не смогло взяться (окно занято): просьба возвращается в очередь. */
  release(candidateId: string, id: string, now: Date): void {
    this.setStatus(candidateId, id, 'queued', now);
  }

  fail(candidateId: string, id: string, now: Date): void {
    this.setStatus(candidateId, id, 'failed', now);
  }

  private setStatus(candidateId: string, id: string, status: Row['status'], now: Date): void {
    this.database
      .prepare(
        `UPDATE application_chat_requests SET status = ?, changed_at = ?
         WHERE id = ? AND candidate_id = ? AND status = 'taken'`,
      )
      .run(status, now.toISOString(), id, candidateId);
  }

  /** Просьба исполнена: строка с текстом больше не нужна. */
  complete(candidateId: string, id: string): StoredChatRequest | null {
    const row = this.rows('id = ? AND candidate_id = ?', id, candidateId)[0];
    if (!row) return null;
    this.database.prepare('DELETE FROM application_chat_requests WHERE id = ?').run(id);
    return this.view(row, new Date());
  }

  /** Площадка уже показывает этот ответ: «не отправлено» было бы неправдой. */
  settleDelivered(
    candidateId: string,
    applicationId: string,
    messages: readonly ChatMessage[],
  ): void {
    for (const request of this.forApplication(candidateId, applicationId, new Date())) {
      if (request.kind !== 'reply' || !isDelivered(messages, request.text, request.createdAt)) {
        continue;
      }
      this.database.prepare('DELETE FROM application_chat_requests WHERE id = ?').run(request.id);
    }
  }

  /** Чат отклика сменился: написанное в прежний туда не уходит. */
  discard(candidateId: string, applicationId: string): void {
    this.database
      .prepare(
        'DELETE FROM application_chat_requests WHERE candidate_id = ? AND application_id = ?',
      )
      .run(candidateId, applicationId);
  }

  exportAll(candidateId: string): StoredChatRequest[] {
    const now = new Date();
    return this.rows('candidate_id = ?', candidateId).map((row) => this.view(row, now));
  }
}
