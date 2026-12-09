import { useId, useState, type FormEvent } from 'react';
import type { CandidateMemory } from '../../coach/coachApi';
import { Icon } from '../kit/Icon';
import { ResultLine } from '../kit/ResultLine';
import { useIsMobile } from '../kit/useMediaQuery';
import { buildNodePath } from '../routes';
import { Link } from '../shell/Link';
import { ErrorRow } from './parts';
import type { FactDecision } from './useDialog';

export interface FactCardProps {
  readonly fact: CandidateMemory;
  readonly onDecide: (id: string, decision: FactDecision) => Promise<void>;
}

interface StepProps {
  readonly statement: string;
  readonly busy: boolean;
  readonly onDecide: (decision: FactDecision) => void;
  readonly onStep: (step: 'ask' | 'edit') => void;
}

function Ask({ statement, busy, onDecide, onStep }: StepProps) {
  return (
    <>
      <p className="ec-title">Записать в профиль: {statement}</p>
      <div className="msg-acts act-row">
        <button
          className="btn is-sm is-write"
          type="button"
          disabled={busy}
          onClick={() => onDecide({ action: 'confirm' })}
        >
          Верно
        </button>
        <button
          className="btn is-sm is-line"
          type="button"
          disabled={busy}
          onClick={() => onStep('edit')}
        >
          Исправить
        </button>
        <button
          className="btn is-sm is-line"
          type="button"
          disabled={busy}
          onClick={() => onDecide({ action: 'delete' })}
        >
          Не нужно
        </button>
      </div>
    </>
  );
}

function Edit({ statement, busy, onDecide, onStep }: StepProps) {
  const fieldId = useId();
  const [draft, setDraft] = useState(statement);
  function save(event: FormEvent) {
    event.preventDefault();
    const next = draft.trim();
    if (next) onDecide({ action: 'correct', statement: next });
  }
  return (
    <form className="field" onSubmit={save}>
      <label htmlFor={fieldId}>Запись в профиль</label>
      <textarea
        id={fieldId}
        value={draft}
        disabled={busy}
        onChange={(event) => setDraft(event.target.value)}
      />
      <div className="msg-acts act-row">
        <button className="btn is-sm is-write" type="submit" disabled={busy || !draft.trim()}>
          Сохранить
        </button>
        <button
          className="btn is-sm is-line"
          type="button"
          disabled={busy}
          onClick={() => onStep('ask')}
        >
          Отмена
        </button>
      </div>
    </form>
  );
}

/** Решённая запись: на 390 с самой записью и переходом в профиль. */
function Saved({ statement }: { readonly statement: string }) {
  const mobile = useIsMobile();
  if (!mobile) return <ResultLine text="Записано в профиль" />;
  return (
    <p className="res-row fc-saved" role="status">
      <Icon name="checkc" />
      <span className="res-t">Записано в профиль: {statement}</span>
      <Link className="res-act" to={buildNodePath('s01')}>
        Открыть в профиле
      </Link>
    </p>
  );
}

/**
 * Запись из разговора (макеты K1 и K7): в профиль попадает только после «Верно».
 * Ожидание, ошибка и результат — на месте карточки.
 */
export function FactCard({ fact, onDecide }: FactCardProps) {
  const [step, setStep] = useState<'ask' | 'edit'>('ask');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<FactDecision | null>(null);
  const mobile = useIsMobile();

  if (fact.status !== 'proposed') return <Saved statement={fact.statement} />;

  async function decide(decision: FactDecision) {
    setBusy(true);
    setFailed(null);
    try {
      await onDecide(fact.id, decision);
    } catch {
      setFailed(decision);
    } finally {
      setBusy(false);
    }
  }

  const Step = step === 'ask' ? Ask : Edit;
  return (
    <section className="ec fc" aria-label="Запись в профиль, нужно ваше решение" aria-busy={busy}>
      <Step
        statement={fact.statement}
        busy={busy}
        onDecide={(decision) => void decide(decision)}
        onStep={(next) => {
          setFailed(null);
          setStep(next);
        }}
      />
      {failed ? (
        <ErrorRow
          text="Не сохранилось"
          // Поправку повторяет «Сохранить»: повтор отсюда записал бы прежний текст.
          onRetry={mobile && failed.action !== 'correct' ? () => void decide(failed) : undefined}
        />
      ) : null}
    </section>
  );
}
