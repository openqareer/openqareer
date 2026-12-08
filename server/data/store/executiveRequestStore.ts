import type { DatabaseSync } from 'node:sqlite';

import type { ExecutiveRequestStatus, StoredExecutiveRequest } from '../candidateStore';
import type { SealedText } from '../sealedText';

interface ExecutiveRequestRow {
  id: string;
  candidate_id: string;
  request_cipher: string;
  status: ExecutiveRequestStatus;
  created_at: string;
  updated_at: string;
}

interface ExecutiveRequestPayload {
  readonly task: string;
  readonly timeline: string;
  readonly profileSharingConsentAt?: string;
  readonly profileSharingConsentVersion?: string;
}

/** B835: no new requests are accepted; earlier ones remain part of the candidate's data export. */
export function exportExecutiveRequests(
  database: DatabaseSync,
  sealedText: SealedText,
  candidateId: string,
): StoredExecutiveRequest[] {
  const rows = database
    .prepare(
      'SELECT * FROM executive_requests WHERE candidate_id = ? ORDER BY created_at DESC, id DESC',
    )
    .all(candidateId) as unknown as ExecutiveRequestRow[];
  return rows.map((row) => toStoredRequest(row, sealedText));
}

function toStoredRequest(row: ExecutiveRequestRow, sealedText: SealedText): StoredExecutiveRequest {
  const input = JSON.parse(
    sealedText.open(row.request_cipher, associatedData(row.candidate_id, row.id)),
  ) as ExecutiveRequestPayload;
  return {
    id: row.id,
    task: input.task,
    timeline: input.timeline,
    status: row.status,
    profileSharingConsent: Boolean(input.profileSharingConsentAt),
    profileSharingConsentAt: input.profileSharingConsentAt ?? null,
    profileSharingConsentVersion: input.profileSharingConsentVersion ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function associatedData(candidateId: string, requestId: string): string {
  return 'executive-request:v1:' + candidateId + ':' + requestId;
}
