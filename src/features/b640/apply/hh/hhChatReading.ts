import type { ApplicationChatSync, ChatHistory } from '../../../../../shared/applicationChat';
import type { HhChatFormInput } from '../../../../../shared/hhChatQuestionnaire';
import { readSessionPage } from '../../../connections/connectorSession';
import {
  chatDataUrl,
  chatHistory,
  chatQuestionnaire,
  negotiationChats,
  type HhNegotiationChat,
} from './hhChatParse';
import { ensureSettledHhWindow } from './hhWindow';
import { withHhWindow } from './hhWindowTurn';

/**
 * B807, B795: переписка и анкеты из чатов откликов hh.ru, прочитанные в окне hh.ru кандидата. Только чтение:
 * список откликов и JSON истории чата; страница чата не открывается (она ставит «прочитано»),
 * в чат приложение ничего не пишет. Чаты с непрочитанным не запрашиваются вовсе: не проверено,
 * что чтение истории не ставит «прочитано», а прочтение видит работодатель.
 */
export interface HhChatTarget {
  readonly applicationId: string;
  /** Номер вакансии на hh.ru из адреса отклика. */
  readonly hhVacancyId: string;
}

export interface HhChatFound {
  readonly applicationId: string;
  readonly form: HhChatFormInput;
}

/** B795: что список откликов hh.ru говорит об отклике; чат для этого не открывается. */
export interface HhResponseState {
  readonly applicationId: string;
  readonly lastState: string;
  readonly viewedByEmployer: boolean;
}

/** B795: переписка отклика для сервера. */
export interface HhChatSynced {
  readonly applicationId: string;
  readonly sync: ApplicationChatSync;
}

export interface HhChatsRead {
  readonly forms: readonly HhChatFound[];
  readonly states: readonly HhResponseState[];
  readonly chats: readonly HhChatSynced[];
}

/** Что сервер уже знает о чате отклика: не изменившиеся не перечитываются. */
export type HhKnownChats = ReadonlyMap<
  string,
  { readonly listCount: number; readonly listArchived: boolean; readonly unread: boolean }
>;

const NOTHING_READ: HhChatsRead = { forms: [], states: [], chats: [] };

/** Чтение страницы в окне hh.ru; подменяется в тестах. */
export type HhPageReader = (url: string) => Promise<string | null>;

const NEGOTIATIONS_URL = 'https://hh.ru/applicant/negotiations';
/** Чатов за один проход: окно hh.ru одно, остальные действия ждут его. */
export const HH_CHAT_READS_MAX = 10;

const readInWindow: HhPageReader = async (url) => {
  const page = await readSessionPage('hh', url);
  return page.ok && page.body ? page.body : null;
};

interface Listed extends HhNegotiationChat {
  readonly applicationId: string;
}

/** Список откликов идёт новыми вперёд: у повторного отклика берётся первая запись вакансии. */
function listedTargets(
  chats: readonly HhNegotiationChat[],
  targets: readonly HhChatTarget[],
): readonly Listed[] {
  const byVacancy = new Map(targets.map((target) => [target.hhVacancyId, target.applicationId]));
  const seen = new Set<string>();
  return chats.flatMap((chat) => {
    const applicationId = byVacancy.get(chat.vacancyId);
    if (!applicationId || seen.has(applicationId)) return [];
    seen.add(applicationId);
    return [{ ...chat, applicationId }];
  });
}

/** Прочитанные кандидатом чаты, изменившиеся с прошлого раза; открытые раньше архивных. */
function chatsToRead(listed: readonly Listed[], known: HhKnownChats): readonly Listed[] {
  return listed
    .filter((chat) => {
      const stored = known.get(chat.applicationId);
      const changed =
        stored?.listCount !== chat.messages ||
        stored.listArchived !== chat.archived ||
        stored.unread;
      return !chat.unread && chat.messages > 0 && changed;
    })
    .sort((a, b) => Number(a.archived) - Number(b.archived))
    .slice(0, HH_CHAT_READS_MAX);
}

const synced = (chat: Listed, history: ChatHistory | null): HhChatSynced => ({
  applicationId: chat.applicationId,
  sync: {
    chatId: chat.chatId,
    listCount: chat.messages,
    listArchived: chat.archived,
    unread: chat.hasNew,
    unreadAt: chat.hasNew ? chat.changedAt : null,
    history: history && { ...history, closed: history.closed || chat.archived },
  },
});

/**
 * Состояния откликов, переписка и анкеты в прочитанных кандидатом чатах — по одному списку.
 * О непрочитанном чате сообщается только то, что в нём есть новое: сам чат не запрашивается.
 */
export async function findChatForms(
  targets: readonly HhChatTarget[],
  read: HhPageReader = readInWindow,
  known: HhKnownChats = new Map(),
): Promise<HhChatsRead> {
  if (targets.length === 0) return NOTHING_READ;
  const list = await read(NEGOTIATIONS_URL);
  if (!list) return NOTHING_READ;
  const listed = listedTargets(negotiationChats(list), targets);
  const forms: HhChatFound[] = [];
  const chats = listed.filter((chat) => chat.hasNew).map((chat) => synced(chat, null));
  for (const chat of chatsToRead(listed, known)) {
    const body = await read(chatDataUrl(chat.chatId));
    const history = body ? chatHistory(body) : null;
    // Вместо истории пришло другое (вход, проверка, отказ): больше в этот проход не стучимся.
    if (!body || !history) break;
    chats.push(synced(chat, history));
    const askable = !chat.archived && chat.messages > 1;
    const form = askable ? chatQuestionnaire(body, chat.chatId) : null;
    if (form) forms.push({ applicationId: chat.applicationId, form });
  }
  const states = listed.map(({ applicationId, lastState, viewedByEmployer }) => ({
    applicationId,
    lastState,
    viewedByEmployer,
  }));
  return { forms, states, chats };
}

/** Проход в настольном приложении: без входа в hh.ru не читаем ничего. */
export async function readChatFormsInApp(
  targets: readonly HhChatTarget[],
  known: HhKnownChats = new Map(),
): Promise<HhChatsRead> {
  if (targets.length === 0) return NOTHING_READ;
  return withHhWindow(async () => {
    if ((await ensureSettledHhWindow()) !== 'ready') return NOTHING_READ;
    return findChatForms(targets, readInWindow, known);
  });
}

/**
 * B795: кандидат нажал «Открыть сообщение» — читается ровно этот чат. `null` — прочитать не вышло.
 */
export async function readOpenedChat(
  chatId: string,
  read: HhPageReader = readInWindow,
  /** Без нажатия кандидата чат с непрочитанным не запрашивается. */
  options: { readonly onlyRead?: boolean } = {},
): Promise<ApplicationChatSync | null> {
  const list = await read(NEGOTIATIONS_URL);
  const listed = list ? negotiationChats(list).find((chat) => chat.chatId === chatId) : undefined;
  if (!listed || (options.onlyRead && listed.hasNew)) return null;
  const body = await read(chatDataUrl(chatId));
  const history = body ? chatHistory(body) : null;
  if (!history) return null;
  const { sync } = synced({ ...listed, applicationId: '' }, history);
  return { ...sync, unread: false, unreadAt: null };
}

/**
 * Ответы уходят в чат только по кнопке кандидата. Вставка в поле чата из приложения не подключена:
 * страница чата при открытии ставит «прочитано», а отправку проверяем только на настоящем ответе
 * владельца. До тех пор — `unavailable`, и кнопка копирует ответы и открывает чат.
 */
export interface HhChatAnswerPlacer {
  place(chatUrl: string, text: string): Promise<'placed' | 'unavailable'>;
}

export const hhChatAnswerPlacer: HhChatAnswerPlacer = {
  place: async () => 'unavailable',
};
