import { DatabaseSync } from 'node:sqlite';
import {
  type ApplicationChat,
  type ApplicationChatMark,
  type ApplicationChatSync,
  type ChatMessage,
  isDelivered,
} from '../../shared/applicationChat';
import { SealedText } from '../data/sealedText';
import { applySqliteBusyTimeout } from '../data/sqliteBusyTimeout';

/**
 * B795: переписка по отклику. Только новая таблица. Сообщения — персональные данные и хранятся
 * запечатанными; строка исчезает вместе с откликом и аккаунтом (каскад).
 */
export const APPLICATION_CHAT_SCHEMA = `
CREATE TABLE IF NOT EXISTS application_chats (
  candidate_id TEXT NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
  application_id TEXT NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  chat_id TEXT NOT NULL,
  messages_cipher TEXT,
  list_count INTEGER NOT NULL,
  list_archived INTEGER NOT NULL,
  unread INTEGER NOT NULL,
  unread_at TEXT,
  closed INTEGER NOT NULL,
  seen_at TEXT,
  synced_at TEXT NOT NULL,
  PRIMARY KEY (candidate_id, application_id)
) STRICT;
CREATE INDEX IF NOT EXISTS application_chats_application ON application_chats (application_id);
`;

/** Историю ещё не читали: любое число из списка с этим не совпадёт. */
const NEVER_READ = -1;

interface Row {
  application_id: string;
  chat_id: string;
  messages_cipher: string | null;
  list_count: number;
  list_archived: number;
  unread: number;
  unread_at: string | null;
  closed: number;
  seen_at: string | null;
  synced_at: string;
}

export interface ExportedApplicationChat extends ApplicationChat {
  readonly applicationId: string;
  readonly syncedAt: string;
}

export class SqliteApplicationChatRepository {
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
    if (!encryptionKey) throw new Error('application_chat_encryption_key_missing');
    this.sealedText = new SealedText(encryptionKey);
    if (this.ownsDatabase) {
      this.database.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
    }
    applySqliteBusyTimeout(this.database);
    this.database.exec(APPLICATION_CHAT_SCHEMA);
  }

  close(): void {
    if (this.ownsDatabase) this.database.close();
  }

  private scope(candidateId: string, applicationId: string): string {
    return `application-chat:${candidateId}:${applicationId}`;
  }

  /** Повреждённая запись равна пустой: приложение прочитает чат заново. */
  private messages(candidateId: string, row: Row): readonly ChatMessage[] {
    if (!row.messages_cipher) return [];
    try {
      const scope = this.scope(candidateId, row.application_id);
      return JSON.parse(this.sealedText.open(row.messages_cipher, scope)) as ChatMessage[];
    } catch {
      return [];
    }
  }

  private row(candidateId: string, applicationId: string): Row | null {
    const row = this.database
      .prepare('SELECT * FROM application_chats WHERE candidate_id = ? AND application_id = ?')
      .get(candidateId, applicationId) as Row | undefined;
    return row ?? null;
  }

  private rows(candidateId: string): Row[] {
    return this.database
      .prepare('SELECT * FROM application_chats WHERE candidate_id = ? ORDER BY application_id')
      .all(candidateId) as unknown as Row[];
  }

  private view(candidateId: string, row: Row): ApplicationChat {
    return {
      messages: this.messages(candidateId, row),
      unread: row.unread === 1,
      closed: row.closed === 1,
    };
  }

  get(candidateId: string, applicationId: string): ApplicationChat | null {
    const row = this.row(candidateId, applicationId);
    return row ? this.view(candidateId, row) : null;
  }

  /** Без истории (непрочитанный чат) прежние сообщения и их счётчик остаются. */
  save(candidateId: string, applicationId: string, input: ApplicationChatSync, now: Date): void {
    const known = this.row(candidateId, applicationId);
    // Прочитано до нашего ответа, а пришло после: такая история стёрла бы его.
    const outdated = Boolean(known && input.listCount < known.list_count);
    const history = outdated ? null : input.history;
    const cipher = history
      ? this.sealedText.seal(
          JSON.stringify(history.messages),
          this.scope(candidateId, applicationId),
        )
      : (known?.messages_cipher ?? null);
    const closed = history ? history.closed : input.listArchived || known?.closed === 1;
    // Кандидат уже открыл этот чат у нас, а площадка всё ещё считает его непрочитанным.
    const opened = !history && known?.unread === 0 && known.list_count === input.listCount;
    const unread = input.unread && !opened;
    this.database
      .prepare(
        `INSERT INTO application_chats (candidate_id, application_id, chat_id, messages_cipher,
           list_count, list_archived, unread, unread_at, closed, seen_at, synced_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(candidate_id, application_id) DO UPDATE SET
           chat_id = excluded.chat_id, messages_cipher = excluded.messages_cipher,
           list_count = excluded.list_count, list_archived = excluded.list_archived,
           unread = excluded.unread, unread_at = excluded.unread_at, closed = excluded.closed,
           synced_at = excluded.synced_at`,
      )
      .run(
        candidateId,
        applicationId,
        input.chatId,
        cipher,
        history ? input.listCount : (known?.list_count ?? NEVER_READ),
        history ? Number(input.listArchived) : (known?.list_archived ?? 0),
        Number(unread),
        unread ? input.unreadAt : null,
        Number(closed),
        // Прочитанное на площадке до первого чтения приложением новым не считается.
        known ? known.seen_at : input.unread ? null : (history?.messages.at(-1)?.sentAt ?? null),
        now.toISOString(),
      );
  }

  chatId(candidateId: string, applicationId: string): string | null {
    return this.row(candidateId, applicationId)?.chat_id ?? null;
  }

  /** Ответ ушёл: он сразу виден в диалоге, если чтение чата его ещё не принесло. */
  appendReply(
    candidateId: string,
    applicationId: string,
    reply: { readonly text: string; readonly createdAt: string },
    now: Date,
  ): void {
    const row = this.row(candidateId, applicationId);
    if (!row) return;
    const known = this.messages(candidateId, row);
    if (isDelivered(known, reply.text, reply.createdAt)) return;
    const messages = [...known, { from: 'candidate', text: reply.text, sentAt: now.toISOString() }];
    const cipher = this.sealedText.seal(
      JSON.stringify(messages),
      this.scope(candidateId, applicationId),
    );
    this.database
      .prepare(
        // Площадка насчитает на одно сообщение больше; иное число означает, что есть что читать.
        `UPDATE application_chats SET messages_cipher = ?, synced_at = ?,
           list_count = CASE WHEN list_count < 0 THEN list_count ELSE list_count + 1 END
         WHERE candidate_id = ? AND application_id = ?`,
      )
      .run(cipher, now.toISOString(), candidateId, applicationId);
  }

  /** Кандидат увидел диалог: пометка гаснет. Непрочитанное на площадке так не гаснет. */
  markSeen(candidateId: string, applicationId: string): void {
    const row = this.row(candidateId, applicationId);
    const last = row ? this.messages(candidateId, row).at(-1) : undefined;
    if (!last) return;
    this.database
      .prepare(
        'UPDATE application_chats SET seen_at = ? WHERE candidate_id = ? AND application_id = ?',
      )
      .run(last.sentAt, candidateId, applicationId);
  }

  marks(candidateId: string): ApplicationChatMark[] {
    return this.rows(candidateId).map((row) => {
      const last = this.messages(candidateId, row).at(-1);
      const unanswered = last?.from === 'employer' && last.sentAt > (row.seen_at ?? '');
      const unread = row.unread === 1;
      return {
        applicationId: row.application_id,
        fresh: unread || unanswered,
        newAt: unread ? row.unread_at : unanswered ? last.sentAt : null,
        listCount: row.list_count,
        listArchived: row.list_archived === 1,
        unread,
        syncedAt: row.synced_at,
      };
    });
  }

  exportAll(candidateId: string): ExportedApplicationChat[] {
    return this.rows(candidateId).map((row) => ({
      applicationId: row.application_id,
      ...this.view(candidateId, row),
      syncedAt: row.synced_at,
    }));
  }
}
