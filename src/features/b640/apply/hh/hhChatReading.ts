import type { HhChatFormInput } from '../../../../../shared/hhChatQuestionnaire';
import { readSessionPage } from '../../../connections/connectorSession';
import {
  chatDataUrl,
  chatQuestionnaire,
  negotiationChats,
  type HhNegotiationChat,
} from './hhChatParse';
import { ensureSettledHhWindow } from './hhWindow';

/**
 * B807: анкеты из чатов откликов hh.ru, прочитанные в окне hh.ru кандидата. Только чтение:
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

export interface HhChatsRead {
  readonly forms: readonly HhChatFound[];
  readonly states: readonly HhResponseState[];
}

const NOTHING_READ: HhChatsRead = { forms: [], states: [] };

/** Чтение страницы в окне hh.ru; подменяется в тестах. */
export type HhPageReader = (url: string) => Promise<string | null>;

const NEGOTIATIONS_URL = 'https://hh.ru/applicant/negotiations';
/** Чатов за один проход: окно hh.ru одно, остальные действия ждут его. */
export const HH_CHAT_READS_MAX = 10;

const readInWindow: HhPageReader = async (url) => {
  const page = await readSessionPage('hh', url);
  return page.ok && page.body ? page.body : null;
};

/** Список откликов идёт новыми вперёд: у повторного отклика берётся первая запись вакансии. */
function responseStates(
  chats: readonly HhNegotiationChat[],
  byVacancy: ReadonlyMap<string, string>,
): readonly HhResponseState[] {
  const seen = new Set<string>();
  return chats.flatMap((chat) => {
    const applicationId = byVacancy.get(chat.vacancyId);
    if (!applicationId || seen.has(applicationId)) return [];
    seen.add(applicationId);
    const { lastState, viewedByEmployer } = chat;
    return [{ applicationId, lastState, viewedByEmployer }];
  });
}

/** Состояния откликов и анкеты в прочитанных кандидатом чатах — по одному списку. */
export async function findChatForms(
  targets: readonly HhChatTarget[],
  read: HhPageReader = readInWindow,
): Promise<HhChatsRead> {
  if (targets.length === 0) return NOTHING_READ;
  const list = await read(NEGOTIATIONS_URL);
  if (!list) return NOTHING_READ;
  const byVacancy = new Map(targets.map((target) => [target.hhVacancyId, target.applicationId]));
  const listed = negotiationChats(list);
  const chats = listed
    .filter(
      (chat) =>
        !chat.archived && !chat.unread && chat.messages > 1 && byVacancy.has(chat.vacancyId),
    )
    .slice(0, HH_CHAT_READS_MAX);
  const found: HhChatFound[] = [];
  for (const chat of chats) {
    const body = await read(chatDataUrl(chat.chatId));
    const form = body ? chatQuestionnaire(body, chat.chatId) : null;
    if (form) found.push({ applicationId: byVacancy.get(chat.vacancyId)!, form });
  }
  return { forms: found, states: responseStates(listed, byVacancy) };
}

/** Проход в настольном приложении: без входа в hh.ru не читаем ничего. */
export async function readChatFormsInApp(targets: readonly HhChatTarget[]): Promise<HhChatsRead> {
  if (targets.length === 0) return NOTHING_READ;
  if ((await ensureSettledHhWindow()) !== 'ready') return NOTHING_READ;
  return findChatForms(targets);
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
