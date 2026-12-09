import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ApplicationChatMark } from '../../../../../shared/applicationChat';
import type { HhChatQuestionnaireMark } from '../../../../../shared/hhChatQuestionnaire';
import { hhVacancyIdFromUrl } from '../../../../../shared/hhCandidateSession';
import { isTauriEnvironment } from '../../../../services/desktop/desktopBridge';
import type { ApplicationView } from '../../../applications/applicationsApi';
import { listApplicationChats, saveApplicationChat } from '../../apply/data/applicationChatApi';
import {
  listChatQuestionnaires,
  markChatSubmitted,
  saveChatForm,
  saveHhState,
} from '../../apply/data/hhChatQuestionnaireApi';
import {
  readChatFormsInApp,
  type HhChatSynced,
  type HhChatTarget,
} from '../../apply/hh/hhChatReading';

export type ChatForms = ReadonlyMap<string, HhChatQuestionnaireMark>;
export type ChatMarks = ReadonlyMap<string, ApplicationChatMark>;

export interface HhChats {
  readonly forms: ChatForms;
  readonly marks: ChatMarks;
  /** Кандидат увидел диалог: пометка строки гаснет без перезагрузки. */
  readonly onSeen: (applicationId: string) => void;
}

/** Переписка идёт по отправленному отклику; после отказа и оффера она остаётся. */
const CHAT_STAGES: ReadonlySet<string> = new Set([
  'applied',
  'responded',
  'interview',
  'offer',
  'rejected',
]);

/** Отклики hh.ru, чьи чаты приложение может прочитать. */
export function chatTargets(applications: readonly ApplicationView[]): readonly HhChatTarget[] {
  return applications.flatMap((application) => {
    const hhVacancyId = hhVacancyIdFromUrl(application.vacancy?.url);
    return hhVacancyId && CHAT_STAGES.has(application.stage)
      ? [{ applicationId: application.id, hhVacancyId }]
      : [];
  });
}

/** Короче — это «спасибо» или «когда созвон?», а не ответы на несколько вопросов. */
const ANSWER_MIN_CHARS = 40;

/**
 * Анкеты, на которые кандидат уже ответил в самом чате hh.ru: его реплика позже анкеты. Иначе
 * строка «Откликов» звала бы заполнить то, что отправлено, пока он сам не нажмёт кнопку.
 */
export function answeredInChat(
  chats: readonly HhChatSynced[],
  forms: ReadonlyMap<string, HhChatQuestionnaireMark>,
): readonly string[] {
  return chats.flatMap(({ applicationId, sync }) => {
    const mark = forms.get(applicationId);
    if (!mark || mark.submittedAt) return [];
    const asked = Date.parse(mark.receivedAt);
    const replied = sync.history?.messages.some(
      (message) =>
        message.from === 'candidate' &&
        message.text.length >= ANSWER_MIN_CHARS &&
        Date.parse(message.sentAt) > asked,
    );
    return replied ? [applicationId] : [];
  });
}

interface Scanned {
  /** Появилась анкета или переписка: пометки строк надо перечитать. */
  readonly found: boolean;
  /** Отклики, этап которых hh.ru сдвинул. */
  readonly moved: readonly ApplicationView[];
}

/** В приложении: переписка, анкеты и этапы из откликов hh.ru встают на сервер. */
async function scanChats(
  targets: readonly HhChatTarget[],
  known: readonly ApplicationChatMark[],
  formMarks: ChatForms,
): Promise<Scanned> {
  if (!isTauriEnvironment() || targets.length === 0) return { found: false, moved: [] };
  const stored = new Map(known.map((item) => [item.applicationId, item]));
  const { forms, states, chats } = await readChatFormsInApp(targets, stored);
  // Одна не сохранившаяся анкета не оставляет без переписки и этапов остальные отклики.
  let saved = 0;
  for (const item of forms) {
    saved += await saveChatForm(item.applicationId, item.form).then(
      () => 1,
      () => 0,
    );
  }
  // Один не сохранившийся чат не оставляет без переписки остальные: заберём в следующий раз.
  for (const item of chats) {
    await saveApplicationChat(item.applicationId, item.sync).catch(() => undefined);
  }
  const answered = answeredInChat(chats, formMarks).filter(
    (id) => !forms.some((item) => item.applicationId === id),
  );
  for (const id of answered) await markChatSubmitted(id).catch(() => undefined);
  const moved: ApplicationView[] = [];
  for (const state of states) {
    // «Отклик», который ещё не смотрели, — исходное состояние, слать нечего.
    if (state.lastState === 'RESPONSE' && !state.viewedByEmployer) continue;
    const next = await saveHhState(state);
    if (next) moved.push(next);
  }
  return { found: saved > 0 || chats.length > 0 || answered.length > 0, moved };
}

const byApplication = <T extends { readonly applicationId: string }>(
  items: readonly T[],
): ReadonlyMap<string, T> => new Map(items.map((item) => [item.applicationId, item]));

/**
 * B807, B795: анкеты и пометки переписки по id отклика. Дополняют список: не прочитались — строки
 * показываются без них. В приложении список откликов hh.ru читается один раз за показ списка.
 */
export function useHhChats(
  applications: readonly ApplicationView[] | null,
  onChanged: (next: ApplicationView) => void,
): HhChats {
  const [forms, setForms] = useState<ChatForms>(new Map());
  const [marks, setMarks] = useState<ChatMarks>(new Map());
  const targets = useMemo(() => chatTargets(applications ?? []), [applications]);
  const key = targets.map((target) => target.applicationId).join(',');
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const listForms = async (): Promise<ChatForms> => {
      const items = await listChatQuestionnaires(signal).catch(() => []);
      const next = byApplication(items);
      if (!signal.aborted) setForms(next);
      return next;
    };
    const listMarks = async (): Promise<readonly ApplicationChatMark[]> => {
      const items = await listApplicationChats(signal).catch(() => []);
      if (!signal.aborted) setMarks(byApplication(items));
      return items;
    };
    void Promise.all([listForms(), listMarks()])
      .then(([formMarks, known]) => scanChats(targets, known, formMarks))
      .then(async ({ found, moved }) => {
        moved.forEach(onChanged);
        if (found && !signal.aborted) await Promise.all([listForms(), listMarks()]);
      })
      .catch(() => undefined);
    return () => controller.abort();
    // Проход один на набор откликов, а не на каждую перерисовку списка.
  }, [key]);
  const onSeen = useCallback((applicationId: string) => {
    setMarks((current) => {
      const mark = current.get(applicationId);
      if (!mark?.fresh) return current;
      return new Map(current).set(applicationId, { ...mark, fresh: false, newAt: null });
    });
  }, []);
  return { forms, marks, onSeen };
}
