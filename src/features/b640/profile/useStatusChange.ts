import { useEffect, useState } from 'react';
import type {
  CandidateStatusPreview,
  CandidateStatusState,
} from '../../../../shared/candidateStatus';
import { CoachApiError } from '../../coach/apiClient';
import { B640_HOME_PATH } from '../routes';
import { useShell } from '../shell/ShellContext';
import {
  changeStatus,
  initialChoice,
  previewStatus,
  type StatusChoice,
  type StatusOptions,
} from './statusChoice';

const PREVIEW_DELAY_MS = 400;

type PreviewLoad =
  | { readonly state: 'loading' }
  | { readonly state: 'ready'; readonly preview: CandidateStatusPreview }
  | { readonly state: 'error' };

interface KeyedPreview {
  /** Для какого выбора получен ответ. */
  readonly key: string;
  readonly load: PreviewLoad;
}

const LOADING: PreviewLoad = { state: 'loading' };

export type Preview = PreviewLoad & { readonly retry: () => void };

/**
 * «Что изменится» для выбранного статуса; набор профессии не шлёт запрос на каждую букву.
 * Ответ привязан к выбору: предпросмотр прежнего статуса для нового не показываем.
 */
export function usePreview(choice: StatusChoice): Preview {
  const { status, targetProfession } = choice;
  const key = `${status}|${targetProfession}`;
  const [keyed, setKeyed] = useState<KeyedPreview>({ key, load: LOADING });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const settle = (load: PreviewLoad) => {
      if (!controller.signal.aborted) setKeyed({ key, load });
    };
    setKeyed({ key, load: LOADING });
    const timer = setTimeout(() => {
      previewStatus({ status, targetProfession }, controller.signal).then(
        (preview) => settle({ state: 'ready', preview }),
        () => settle({ state: 'error' }),
      );
    }, PREVIEW_DELAY_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key, status, targetProfession, attempt]);
  const load = keyed.key === key ? keyed.load : LOADING;
  return { ...load, retry: () => setAttempt((value) => value + 1) };
}

export function resolvedOptions(
  preview: CandidateStatusPreview,
  picked: StatusOptions,
): StatusOptions {
  return Object.fromEntries(
    preview.options.map((option) => [option.key, picked[option.key] ?? option.checked]),
  );
}

/** Выбор на экране и его сохранение: после смены — на «Сегодня», там «Вернуть прежний». */
export function useStatusChange(state: CandidateStatusState, search: string) {
  const { navigate } = useShell();
  const [choice, setChoice] = useState<StatusChoice>(() => initialChoice(search, state));
  const [options, setOptions] = useState<StatusOptions>({});
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  function pick(next: StatusChoice) {
    if (next.status !== choice.status) setOptions({});
    setFailed(false);
    setChoice(next);
  }

  async function save(shown: CandidateStatusPreview) {
    if (saving || shown.to !== choice.status) return;
    setSaving(true);
    setFailed(false);
    try {
      await changeStatus(choice, resolvedOptions(shown, options));
      navigate(B640_HOME_PATH);
    } catch (reason) {
      // Статус уже такой (сменили в другой вкладке): менять нечего, идём на «Сегодня».
      if (reason instanceof CoachApiError && reason.code === 'status_unchanged') {
        navigate(B640_HOME_PATH);
        return;
      }
      setFailed(true);
      setSaving(false);
    }
  }

  return { choice, options, saving, failed, pick, save, setOptions };
}
