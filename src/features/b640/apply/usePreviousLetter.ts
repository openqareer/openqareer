import { useEffect, useState } from 'react';
import {
  approveVacancyLetter,
  type ApprovedVacancyLetterInput,
  type ApprovedVacancyLetterResult,
  type StoredLetterApproval,
} from '../../vacancies/vacancyLetterApi';
import type { ApprovalState, LetterScreenState } from '../../vacancies/vacancyLetterController';
import { useIsMobile } from '../kit';
import { readPreviousLetter } from './data/previousLetterApi';
import type { LetterVariantsState } from './useLetterVariants';

export interface PreviousControls {
  readonly restore: () => void;
  readonly busy: boolean;
  readonly failed: boolean;
}

/** Одобрение окна отклика: сверх общего — возврат прежнего письма (только 390). */
export interface ApplyApprovalState extends ApprovalState {
  readonly previous?: PreviousControls;
}

interface Input {
  readonly vacancyId: string;
  /** Документ показанного одобрения; нет — письмо не одобрено. */
  readonly savedId: string | undefined;
  readonly letter: LetterScreenState;
  readonly variants: LetterVariantsState;
  readonly keep: (approved: ApprovedVacancyLetterResult) => void;
}

type Previous = StoredLetterApproval & {
  readonly language: 'en' | 'ru';
  readonly recipient?: ApprovedVacancyLetterInput['recipient'] | null;
};

/** Вернуть можно письмо с известным языком, чьи числа профиль ещё подтверждает. */
function usable(approval: StoredLetterApproval | null | undefined): approval is Previous {
  return Boolean(approval && approval.language && !approval.factsChanged);
}

function usePreviousApproval(vacancyId: string, savedId: string | undefined): Previous | null {
  const mobile = useIsMobile();
  const [found, setFound] = useState<{ readonly key: string; readonly value: Previous } | null>(
    null,
  );
  const key = mobile && savedId ? `${vacancyId}:${savedId}` : null;
  useEffect(() => {
    if (!key) return undefined;
    const controller = new AbortController();
    readPreviousLetter(vacancyId, controller.signal)
      .then(({ approval }) => {
        if (usable(approval)) setFound({ key, value: approval });
      })
      // Прежнее письмо — необязательное действие: не прочиталось — кнопки нет.
      .catch(() => undefined);
    return () => controller.abort();
  }, [vacancyId, key]);
  return found && found.key === key ? found.value : null;
}

function approvalOf(previous: Previous, letter: LetterScreenState): ApprovedVacancyLetterInput {
  const resumeAvailable = letter.draft.pitch?.resumeAvailable;
  return {
    // Адресат — тот, кому писали прежний текст, а не выбранный сейчас.
    ...(previous.recipient ? { recipient: previous.recipient } : {}),
    ...(resumeAvailable === undefined ? {} : { resumeAvailable }),
    circle: letter.circle.circle,
    language: previous.language,
    tone: previous.tone ?? letter.tone,
    ...(previous.subject ? { subject: previous.subject } : {}),
    body: previous.body,
    // Ответ о прежнем письме фактов не называет.
    usedEvidenceIds: [],
    includedWorkplaceIds: letter.draft.workplaces.map((workplace) => workplace.id),
    ...(previous.variantId ? { variantId: previous.variantId } : {}),
  };
}

/** «Вернуть прежний» после одобрения: прежний текст одобряется тем же вызовом и встаёт в поле. */
export function usePreviousLetter({ vacancyId, savedId, letter, variants, keep }: Input): {
  readonly previous: PreviousControls | undefined;
  /** Возвращённое здесь одобрение: его тон и язык показываются у письма. */
  readonly returned: (StoredLetterApproval & { readonly documentId: string }) | null;
} {
  const found = usePreviousApproval(vacancyId, savedId);
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');
  const [returned, setReturned] = useState<StoredLetterApproval | null>(null);
  const restore = (previous: Previous) => {
    setState('busy');
    approveVacancyLetter(vacancyId, approvalOf(previous, letter))
      .then((approved) => {
        variants.restore(previous.variantId, previous.body);
        keep(approved);
        setReturned({ ...previous, ...approved });
        setState('idle');
      })
      .catch(() => setState('failed'));
  };
  const offered = found && found.body.trim() !== letter.draft.text.trim() ? found : null;
  return {
    previous: offered
      ? {
          restore: () => {
            if (state !== 'busy') restore(offered);
          },
          busy: state === 'busy',
          failed: state === 'failed',
        }
      : undefined,
    returned,
  };
}
