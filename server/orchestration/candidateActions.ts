import { z } from 'zod';
import type { CandidateStore } from '../data/candidateStore';
import type { ApplicationView } from '../domain/applicationDerivedFields';
import { APPROVED_LETTER_PREFIX } from '../routes/letterApprovalRead';

/** Сколько последних одобрений читается: чтение не растёт вместе с историей. */
const MAX_APPROVALS_READ = 100;

export interface CandidateActionItem {
  readonly id: string;
  readonly entry: 'action';
  /** Строка после «openqareer»: что сделано. */
  readonly text: string;
  readonly createdAt: string;
  readonly target:
    { readonly kind: 'application'; readonly applicationId: string } | { readonly kind: 'profile' };
}

const approvalSchema = z.object({
  applicationId: z.string(),
  approvedAt: z.string(),
  resume: z
    .object({ kind: z.string(), documentId: z.string(), snapshotAt: z.string() })
    .nullable()
    .optional(),
});

const IMPORT_TEXT = {
  file: 'прочитал ваше резюме',
  hh: 'прочитал ваше резюме',
  linkedin: 'прочитал профиль LinkedIn',
  footprint: 'добавил в профиль найденное о вас в сети',
} as const;

function readApproval(store: CandidateStore, candidateId: string, documentId: string) {
  const stored = store.getDocument(candidateId, documentId);
  if (!stored) return null;
  try {
    const raw: unknown = JSON.parse(Buffer.from(stored.contentBase64, 'base64').toString('utf8'));
    const parsed = approvalSchema.safeParse(raw);
    return parsed.success ? parsed.data : null;
  } catch {
    // Повреждённый снимок не событие: строки о нём нет.
    return null;
  }
}

/** «Название», компания по отклику; отклик удалён или без вакансии — `null`, строки нет. */
function vacancyNames(applications: readonly ApplicationView[]) {
  const known = new Map(
    applications.map((application) => {
      const { vacancy } = application;
      const company = vacancy?.company.trim();
      const name = vacancy ? `«${vacancy.title}»${company ? `, ${company}` : ''}` : null;
      return [application.id, name] as const;
    }),
  );
  return (applicationId: string): string | null => known.get(applicationId) ?? null;
}

type Named = (applicationId: string) => string | null;

function action(
  id: string,
  applicationId: string,
  createdAt: string,
  text: string,
): CandidateActionItem {
  return { id, entry: 'action', text, createdAt, target: { kind: 'application', applicationId } };
}

/** Письма и резюме под вакансию из снимков одобрения: по одной строке на отклик. */
function approvalActions(store: CandidateStore, candidateId: string, named: Named) {
  const documents = store
    .getSnapshot(candidateId)
    .documents.filter(
      (item) => item.kind === 'cover_letter' && item.fileName.startsWith(APPROVED_LETTER_PREFIX),
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, MAX_APPROVALS_READ);
  const rows = new Map<string, CandidateActionItem>();
  for (const document of documents) {
    const approval = readApproval(store, candidateId, document.id);
    const name = approval ? named(approval.applicationId) : null;
    if (!approval || !name) continue;
    const { applicationId, approvedAt, resume } = approval;
    const letter = `action:letter:${applicationId}`;
    if (!rows.has(letter)) {
      const text = `подготовил письмо на вакансию ${name}`;
      rows.set(letter, action(letter, applicationId, approvedAt, text));
    }
    // Копия общего резюме без подгонки — не «резюме под вакансию».
    if (resume?.kind === 'targeted') {
      const id = `action:resume:${resume.documentId}`;
      const text = `собрал резюме под вакансию ${name}`;
      rows.set(id, action(id, applicationId, resume.snapshotAt, text));
    }
  }
  return [...rows.values()];
}

/** Что openqareer сделал для кандидата — только из того, что сервер уже хранит о нём. */
export function listCandidateActions(
  store: CandidateStore,
  candidateId: string,
): CandidateActionItem[] {
  const applications = store.listApplications(candidateId);
  const named = vacancyNames(applications);
  // Отметку «отправлен» ставит и сам кандидат, поэтому берутся только отправки openqareer.
  const byCluster = new Map(applications.map((item) => [item.clusterId, item.id]));
  const sent = store.listOwnSends(candidateId).flatMap(({ clusterId, sentAt }) => {
    const applicationId = byCluster.get(clusterId);
    const name = applicationId ? named(applicationId) : null;
    if (!applicationId || !name) return [];
    const id = `action:sent:${applicationId}:${sentAt}`;
    return [action(id, applicationId, sentAt, `отправил отклик на вакансию ${name}`)];
  });
  const imports = store.listImportSources(candidateId).map((source): CandidateActionItem => ({
    id: `action:import:${source.messageId}`,
    entry: 'action',
    text: IMPORT_TEXT[source.platform],
    createdAt: source.importedAt,
    target: { kind: 'profile' },
  }));
  return [...approvalActions(store, candidateId, named), ...sent, ...imports];
}
