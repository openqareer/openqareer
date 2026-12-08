import { useEffect, useMemo, useState } from 'react';
import type { HhChatQuestionnaireMark } from '../../../../../shared/hhChatQuestionnaire';
import { hhVacancyIdFromUrl } from '../../../../../shared/hhCandidateSession';
import { isTauriEnvironment } from '../../../../services/desktop/desktopBridge';
import type { ApplicationView } from '../../../applications/applicationsApi';
import {
  listChatQuestionnaires,
  saveChatForm,
  saveHhState,
} from '../../apply/data/hhChatQuestionnaireApi';
import { readChatFormsInApp, type HhChatTarget } from '../../apply/hh/hhChatReading';

export type ChatForms = ReadonlyMap<string, HhChatQuestionnaireMark>;

const EMPTY: ChatForms = new Map();
/** Анкета приходит в чат отправленного отклика, пока процесс идёт. */
const OPEN_STAGES: ReadonlySet<string> = new Set(['applied', 'responded', 'interview']);

/** Отклики hh.ru, чьи чаты приложение может прочитать. */
export function chatTargets(applications: readonly ApplicationView[]): readonly HhChatTarget[] {
  return applications.flatMap((application) => {
    const hhVacancyId = hhVacancyIdFromUrl(application.vacancy?.url);
    return hhVacancyId && OPEN_STAGES.has(application.stage)
      ? [{ applicationId: application.id, hhVacancyId }]
      : [];
  });
}

interface Scanned {
  /** Нашлась хоть одна анкета. */
  readonly found: boolean;
  /** Отклики, этап которых hh.ru сдвинул. */
  readonly moved: readonly ApplicationView[];
}

/** В приложении: анкеты и этапы из списка откликов hh.ru встают на сервер. */
async function scanChats(targets: readonly HhChatTarget[]): Promise<Scanned> {
  if (!isTauriEnvironment() || targets.length === 0) return { found: false, moved: [] };
  const { forms, states } = await readChatFormsInApp(targets);
  for (const item of forms) await saveChatForm(item.applicationId, item.form);
  const moved: ApplicationView[] = [];
  for (const state of states) {
    // «Отклик», который ещё не смотрели, — исходное состояние, слать нечего.
    if (state.lastState === 'RESPONSE' && !state.viewedByEmployer) continue;
    const next = await saveHhState(state);
    if (next) moved.push(next);
  }
  return { found: forms.length > 0, moved };
}

/**
 * B807: анкеты из чатов hh.ru по id отклика. Дополняют список: не прочитались — строки
 * показываются без них. В приложении список откликов hh.ru читается один раз за показ списка.
 */
export function useChatForms(
  applications: readonly ApplicationView[] | null,
  onChanged: (next: ApplicationView) => void,
): ChatForms {
  const [forms, setForms] = useState<ChatForms>(EMPTY);
  const targets = useMemo(() => chatTargets(applications ?? []), [applications]);
  const key = targets.map((target) => target.applicationId).join(',');
  useEffect(() => {
    const controller = new AbortController();
    const list = () =>
      listChatQuestionnaires(controller.signal)
        .then((items) => {
          if (!controller.signal.aborted) {
            setForms(new Map(items.map((item) => [item.applicationId, item])));
          }
        })
        .catch(() => undefined);
    void list()
      .then(() => scanChats(targets))
      .then(({ found, moved }) => {
        moved.forEach(onChanged);
        return found && !controller.signal.aborted ? list() : undefined;
      })
      .catch(() => undefined);
    return () => controller.abort();
    // Проход один на набор откликов, а не на каждую перерисовку списка.
  }, [key]);
  return forms;
}
