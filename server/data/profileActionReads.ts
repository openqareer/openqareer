import type { DatabaseSync } from 'node:sqlite';
import { HH_SESSION_SCHEMA } from '../candidate/sqliteHhSessionRepository';
import type { RecordedImportSource } from '../domain/factProvenance';
import { ImportSourceStore } from './store/importSourceStore';

/** Отклик, который отправил openqareer: карточка вакансии и время ответа площадки. */
export interface OwnSend {
  readonly clusterId: string;
  readonly sentAt: string;
}

/** История профиля: импорт и отправки openqareer. Только чтение по id кандидата. */
export interface ProfileActionReader {
  listImportSources(candidateId: string): RecordedImportSource[];
  listOwnSends(candidateId: string): OwnSend[];
}

// Методы объявлены здесь, а не в файлах хранилища: они стоят у предела длины файла.
declare module './candidateStore' {
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type
  interface CandidateStore extends ProfileActionReader {}
}
declare module './sqliteCandidateStore' {
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type
  interface SqliteCandidateStore extends ProfileActionReader {}
}

export function createProfileActionReader(
  database: DatabaseSync,
  requireCandidate: (candidateId: string) => void,
): ProfileActionReader {
  const imports = new ImportSourceStore(database);
  database.exec(HH_SESSION_SCHEMA);
  return {
    listImportSources(candidateId) {
      requireCandidate(candidateId);
      return imports.list(candidateId);
    },
    listOwnSends(candidateId) {
      requireCandidate(candidateId);
      // С кодом сбоя — кандидат досылал сам в окне hh.ru (B708): это не наша отправка.
      return database
        .prepare(
          `SELECT c.card_id AS clusterId, a.finished_at AS sentAt
             FROM hh_apply_attempts a JOIN hh_apply_attempt_cards c ON c.attempt_id = a.id
            WHERE a.candidate_id = ? AND a.outcome = 'sent' AND a.failure_code IS NULL
              AND a.finished_at IS NOT NULL`,
        )
        .all(candidateId) as unknown as OwnSend[];
    },
  };
}
