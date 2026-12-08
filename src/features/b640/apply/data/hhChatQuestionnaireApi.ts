import type { QuestionnaireAnswer } from '../../../../../shared/applicationQuestionnaire';
import type {
  HhChatFormInput,
  HhChatQuestionnaire,
  HhChatQuestionnaireMark,
} from '../../../../../shared/hhChatQuestionnaire';
import type { ApplicationView } from '../../../applications/applicationsApi';
import type { HhResponseState } from '../hh/hhChatReading';
import { apiFetch, readDataArray, readDataObject } from '../../../coach/apiClient';

const JSON_HEADERS = { 'Content-Type': 'application/json' };
const base = (applicationId: string): string =>
  `/api/v1/candidate/applications/${encodeURIComponent(applicationId)}/hh-chat-questionnaire`;

/** B807: анкета из чата отклика hh.ru: вопросы, ответы и подсказки из профиля. */
export async function getChatQuestionnaire(
  applicationId: string,
  signal?: AbortSignal,
): Promise<HhChatQuestionnaire> {
  return readDataObject<HhChatQuestionnaire>(await apiFetch(base(applicationId), { signal }));
}

/** Вопросы, прочитанные приложением в чате hh.ru кандидата. */
export async function saveChatForm(
  applicationId: string,
  form: HhChatFormInput,
): Promise<HhChatQuestionnaire> {
  const response = await apiFetch(base(applicationId), {
    method: 'PUT',
    headers: JSON_HEADERS,
    body: JSON.stringify(form),
  });
  return readDataObject<HhChatQuestionnaire>(response);
}

export async function saveChatAnswers(
  applicationId: string,
  answers: readonly QuestionnaireAnswer[],
): Promise<HhChatQuestionnaire> {
  const response = await apiFetch(`${base(applicationId)}/answers`, {
    method: 'PUT',
    headers: JSON_HEADERS,
    body: JSON.stringify({ answers }),
  });
  return readDataObject<HhChatQuestionnaire>(response);
}

export async function markChatSubmitted(applicationId: string): Promise<void> {
  const response = await apiFetch(`${base(applicationId)}/submitted`, {
    method: 'POST',
    headers: JSON_HEADERS,
    body: '{}',
  });
  await readDataObject<{ submittedAt: string }>(response);
}

/** Анкеты из чатов для строк «Откликов». */
export async function listChatQuestionnaires(
  signal?: AbortSignal,
): Promise<HhChatQuestionnaireMark[]> {
  return readDataArray<HhChatQuestionnaireMark>(
    await apiFetch('/api/v1/candidate/hh-chat-questionnaires', { signal }),
  );
}

/** B795: что список hh.ru говорит об отклике; отклик возвращается, только если этап сдвинулся. */
export async function saveHhState({
  applicationId,
  lastState,
  viewedByEmployer,
}: HhResponseState): Promise<ApplicationView | null> {
  const response = await apiFetch(
    `/api/v1/candidate/applications/${encodeURIComponent(applicationId)}/hh-state`,
    { method: 'PUT', headers: JSON_HEADERS, body: JSON.stringify({ lastState, viewedByEmployer }) },
  );
  if (!response.ok) return null;
  const body = (await response.json()) as { data: ApplicationView; meta: { changed: boolean } };
  return body.meta.changed ? body.data : null;
}
