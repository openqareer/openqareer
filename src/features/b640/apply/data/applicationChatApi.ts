import type {
  ApplicationChatMark,
  ApplicationChatSync,
  ApplicationChatView,
} from '../../../../../shared/applicationChat';
import { apiFetch, readDataArray, readDataObject } from '../../../coach/apiClient';

const JSON_HEADERS = { 'Content-Type': 'application/json' };
const base = (applicationId: string): string =>
  `/api/v1/candidate/applications/${encodeURIComponent(applicationId)}/chat`;

/** B795: переписка по отклику. */
export async function getApplicationChat(
  applicationId: string,
  signal?: AbortSignal,
): Promise<ApplicationChatView> {
  return readDataObject<ApplicationChatView>(await apiFetch(base(applicationId), { signal }));
}

/** Что приложение прочитало в чате отклика. */
export async function saveApplicationChat(
  applicationId: string,
  sync: ApplicationChatSync,
): Promise<void> {
  const response = await apiFetch(base(applicationId), {
    method: 'PUT',
    headers: JSON_HEADERS,
    body: JSON.stringify(sync),
  });
  await readDataObject<ApplicationChatView>(response);
}

/** Кандидат увидел диалог в карточке отклика. */
export async function markApplicationChatSeen(applicationId: string): Promise<void> {
  const response = await apiFetch(`${base(applicationId)}/seen`, {
    method: 'POST',
    headers: JSON_HEADERS,
    body: '{}',
  });
  await readDataObject<ApplicationChatView>(response);
}

/** Пометки о новых сообщениях для строк «Откликов». */
export async function listApplicationChats(signal?: AbortSignal): Promise<ApplicationChatMark[]> {
  return readDataArray<ApplicationChatMark>(
    await apiFetch('/api/v1/candidate/application-chats', { signal }),
  );
}
