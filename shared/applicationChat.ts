/**
 * B795: переписка с работодателем внутри карточки отклика. Читает её приложение в сессии
 * кандидата, сервер хранит копию, чтобы она открывалась и с телефона.
 */

export const CHAT_MESSAGE_MAX_LENGTH = 4000;
export const CHAT_MESSAGES_MAX = 100;
export const CHAT_ID_MAX_LENGTH = 32;

export interface ChatMessage {
  readonly from: 'employer' | 'candidate';
  readonly text: string;
  readonly sentAt: string;
}

export interface ChatHistory {
  /** Писать работодателю больше нельзя. */
  readonly closed: boolean;
  readonly messages: readonly ChatMessage[];
}

/** Что приложение узнало о чате отклика. */
export interface ApplicationChatSync {
  readonly chatId: string;
  /** Число сообщений и архив по списку откликов: по ним видно, что чат изменился. */
  readonly listCount: number;
  readonly listArchived: boolean;
  /** Есть непрочитанное сообщение работодателя. */
  readonly unread: boolean;
  readonly unreadAt: string | null;
  /** `null` — историю не читали: непрочитанный чат приложение само не открывает. */
  readonly history: ChatHistory | null;
}

export interface ApplicationChat extends ChatHistory {
  readonly unread: boolean;
}

export type ChatRequestKind = 'reply' | 'open';
/** `pending` — ждёт настольное приложение или идёт; `failed` — не получилось. */
export type ChatRequestState = 'pending' | 'failed';
export type ChatRequestOutcome = 'done' | 'failed' | 'busy';

/** Просьба кандидата, взятая настольным приложением. */
export interface ChatRequestTask {
  readonly id: string;
  readonly applicationId: string;
  readonly kind: ChatRequestKind;
  readonly chatId: string;
  /** Пусто для «открыть». */
  readonly text: string;
}

/** Расхождение часов площадки и сервера. */
const CLOCK_SKEW_MS = 60 * 1000;

/** Есть ли уже в диалоге реплика кандидата, написанная в `since` или позже. */
export function isDelivered(
  messages: readonly ChatMessage[],
  text: string,
  since: string,
): boolean {
  const from = Date.parse(since) - CLOCK_SKEW_MS;
  return messages.some(
    (message) =>
      message.from === 'candidate' &&
      message.text.trim() === text.trim() &&
      Date.parse(message.sentAt) >= from,
  );
}

/** Ответ сервера для карточки отклика. */
export interface ApplicationChatView {
  /** Площадка вакансии подключена: переписку есть откуда читать. */
  readonly connected: boolean;
  readonly chat: ApplicationChat | null;
  /** Ответ кандидата, который ещё не ушёл. */
  readonly reply: { readonly text: string; readonly state: ChatRequestState } | null;
  /** Просьба открыть непрочитанное. */
  readonly opening: ChatRequestState | null;
}

/** Строка «Откликов»: новое сообщение и то, что уже прочитано приложением. */
export interface ApplicationChatMark {
  readonly applicationId: string;
  readonly fresh: boolean;
  /** Когда работодатель написал; `null` — площадка не сказала. */
  readonly newAt: string | null;
  readonly listCount: number;
  readonly listArchived: boolean;
  /** Площадка говорила о непрочитанном: после прочтения чат надо перечитать. */
  readonly unread: boolean;
  readonly syncedAt: string;
}
