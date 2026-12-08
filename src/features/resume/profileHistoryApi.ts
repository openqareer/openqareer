import { apiFetch, malformedResponseError, readData, readDataObject } from '../coach/apiClient';

export type ProfileHistoryActor = 'candidate' | 'consultant' | 'import' | 'skill_check';

export interface ProfileHistoryItem {
  readonly id: string;
  readonly actor: ProfileHistoryActor;
  readonly section: string;
  readonly kind: 'value' | 'confirmation';
  readonly itemId: string | null;
  readonly label: string;
  readonly previousText: string;
  readonly appliedText: string;
  readonly details?: readonly string[];
  readonly createdAt: string;
  readonly revertedAt: string | null;
  /** Только у статуса, дохода и фото: сервер говорит, можно ли отменить из «Истории». */
  readonly revertable?: boolean;
  /** Только у них же: сервер подтверждает, что отменённую правку можно вернуть. */
  readonly reappliable?: boolean;
}

/** Отбор по источнику правки (p10). */
export type ProfileHistorySource = 'candidate' | 'consultant';
export type ProfileHistorySources = Readonly<Record<'all' | ProfileHistorySource, number>>;

export interface ProfileHistoryPage {
  readonly entries: readonly ProfileHistoryItem[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
  /** Счёт по источникам; до обновления сервера поля нет. */
  readonly sources?: ProfileHistorySources;
}

export async function getProfileHistory(
  page: number,
  signal?: AbortSignal,
  source?: ProfileHistorySource,
): Promise<ProfileHistoryPage> {
  const filter = source ? `&source=${source}` : '';
  const response = await apiFetch(`/api/v1/candidate/profile/history?page=${page}${filter}`, {
    signal,
  });
  const data = await readDataObject<ProfileHistoryPage>(response);
  if (!Array.isArray(data.entries)) throw malformedResponseError();
  return data;
}

/** Дело openqareer в «Истории»: письмо, резюме под вакансию, отклик, чтение источника. */
export interface ProfileActionItem {
  readonly id: string;
  readonly entry: 'action';
  readonly text: string;
  readonly createdAt: string;
  readonly target:
    { readonly kind: 'application'; readonly applicationId: string } | { readonly kind: 'profile' };
}

export type ProfileTimelineView = 'all' | 'edits' | 'actions';

export interface ProfileTimelinePage {
  readonly entries: readonly (ProfileHistoryItem | ProfileActionItem)[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
  /** Счёт правок и дел; до обновления сервера поля нет. */
  readonly counts?: Readonly<Record<'edits' | 'actions', number>>;
}

export async function getProfileTimeline(
  page: number,
  view: ProfileTimelineView,
  signal?: AbortSignal,
): Promise<ProfileTimelinePage> {
  const response = await apiFetch(`/api/v1/candidate/profile/history?page=${page}&view=${view}`, {
    signal,
  });
  const data = await readDataObject<ProfileTimelinePage>(response);
  if (!Array.isArray(data.entries)) throw malformedResponseError();
  return data;
}

export async function revertProfileHistoryEntry(changeId: string): Promise<void> {
  const response = await apiFetch(
    `/api/v1/candidate/profile/history/${encodeURIComponent(changeId)}/revert`,
    { method: 'POST' },
  );
  await readData<{ reverted: true }>(response);
}

export async function confirmProfileExperience(experienceId: string): Promise<void> {
  const response = await apiFetch(
    `/api/v1/candidate/profile/experience/${encodeURIComponent(experienceId)}/confirm`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    },
  );
  await readData<{ confirmed: true }>(response);
}
