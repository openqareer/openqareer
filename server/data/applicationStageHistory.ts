import type { DatabaseSync } from 'node:sqlite';
import type { ApplicationStage } from '../../shared/applicationStage';

export interface ApplicationStageHistoryMethods {
  /** B795: был ли отклик уже на этом этапе — тогда кандидат его оттуда увёл сам. */
  hasReachedStage(candidateId: string, applicationId: string, stage: ApplicationStage): boolean;
}

export function createApplicationStageHistoryMethods(
  database: DatabaseSync,
  requireCandidate: (candidateId: string) => void,
): ApplicationStageHistoryMethods {
  return {
    hasReachedStage(candidateId, applicationId, stage) {
      requireCandidate(candidateId);
      return Boolean(
        database
          .prepare(
            `SELECT 1 FROM application_events
             WHERE candidate_id = ? AND application_id = ? AND kind = 'stage' AND to_stage = ?`,
          )
          .get(candidateId, applicationId, stage),
      );
    },
  };
}

declare module './sqliteCandidateStore' {
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type
  interface SqliteCandidateStore extends ApplicationStageHistoryMethods {}
}
