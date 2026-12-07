import { useCallback, useState } from 'react';
import { apiErrorMessage } from '../../coach/apiClient';
import { getCandidate } from '../../coach/candidateSnapshotApi';
import { changeMemory, type CandidateMemory } from '../../coach/coachApi';
import { useAsync } from '../responses/data/useAsync';
import { Button, Icon } from '../kit';

interface LetterFactsProps {
  /** Факты, на которых построено письмо. */
  readonly ids: readonly string[];
  /** Пересобрать письмо после исправленного факта; `null` — письмо уже одобрено. */
  readonly onRebuild: (() => void) | null;
}

interface FactProps {
  readonly fact: CandidateMemory;
  /** `false` — не сохранилось: набранный текст остаётся на месте. */
  readonly onChange: (statement: string | null) => Promise<boolean>;
}

/** Правка факта на месте: новый текст сохраняется в профиле. */
function FactEditor({ fact, busy, onSave, onCancel }: {
  readonly fact: CandidateMemory;
  readonly busy: boolean;
  readonly onSave: (statement: string) => void;
  readonly onCancel: () => void;
}) {
  const [text, setText] = useState(fact.statement);
  return (
    <span className="ap-fact-t">
      <textarea
        aria-label="Исправленный факт"
        value={text}
        rows={3}
        onChange={(event) => setText(event.currentTarget.value)}
      />
      <span className="ap-fact-acts">
        <Button size="sm" busy={busy} disabled={!text.trim()} onClick={() => onSave(text.trim())}>
          Сохранить
        </Button>
        <Button size="sm" variant="quiet" onClick={onCancel}>
          Отмена
        </Button>
      </span>
    </span>
  );
}

function Fact({ fact, onChange }: FactProps) {
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const save = async (statement: string | null) => {
    setBusy(true);
    const saved = await onChange(statement);
    setBusy(false);
    if (statement !== null) setEditing(!saved);
  };
  const confirmed = fact.confidence === 'candidate-confirmed';
  return (
    <li className={confirmed ? 'ap-fact is-ok' : 'ap-fact'}>
      <Icon name={confirmed ? 'checkc' : 'question'} />
      {editing ? (
        <FactEditor
          fact={fact}
          busy={busy}
          onCancel={() => setEditing(false)}
          onSave={(statement) => void save(statement)}
        />
      ) : (
        <span className="ap-fact-t">
          {fact.statement}
          {confirmed ? (
            // Слово видно в карточке сайта компании (g06s); в ячейках его заменяет значок.
            <span className="ap-fact-ok">
              <Icon name="check" />
              верно
            </span>
          ) : (
            <span className="ap-fact-acts">
              <Button size="sm" busy={busy} onClick={() => void save(null)}>
                Верно
              </Button>
              <Button size="sm" variant="quiet" onClick={() => setEditing(true)}>
                Исправить
              </Button>
            </span>
          )}
        </span>
      )}
    </li>
  );
}

function LoadFailed({ text, onRetry }: { readonly text: string; readonly onRetry: () => void }) {
  return (
    <section className="ap-grp" aria-label="Проверьте факты">
      <p className="ap-note" role="alert">
        {text}
      </p>
      <Button size="sm" icon="repeat" onClick={onRetry}>
        Повторить
      </Button>
    </section>
  );
}

/** Сохраняет подтверждение или правку факта и перечитывает список. */
function useFactChange(reload: () => void) {
  const [error, setError] = useState<string | null>(null);
  const [corrected, setCorrected] = useState(false);
  const change = async (id: string, statement: string | null): Promise<boolean> => {
    setError(null);
    try {
      await changeMemory(
        id,
        statement === null ? { action: 'confirm' } : { action: 'correct', statement },
      );
      if (statement !== null) setCorrected(true);
      reload();
      return true;
    } catch (reason) {
      setError(apiErrorMessage(reason, 'Не получилось сохранить. Повторите.'));
      return false;
    }
  };
  return { error, corrected, change };
}

/** «Проверьте факты»: на чём построено письмо; непроверенное подтверждают или правят здесь же. */
export function LetterFacts({ ids, onRebuild }: LetterFactsProps) {
  const load = useCallback(() => getCandidate(), []);
  const { state, reload } = useAsync(load, 'Факты не загрузились.');
  const { error, corrected, change } = useFactChange(reload);
  const memory = state.data?.memory ?? [];
  const facts = ids.flatMap((id) => memory.filter((item) => item.id === id));
  if (state.status === 'error' && ids.length > 0 && facts.length === 0) {
    return <LoadFailed text={state.error} onRetry={reload} />;
  }
  if (facts.length === 0) return null;
  return (
    <section className="ap-grp" aria-labelledby="ap-facts">
      <h2 id="ap-facts" className="ap-gh">
        Проверьте факты
      </h2>
      <ul className="ap-list">
        {facts.map((fact) => (
          <Fact key={fact.id} fact={fact} onChange={(statement) => change(fact.id, statement)} />
        ))}
      </ul>
      {error ? (
        <p className="ap-note" role="alert">
          {error}
        </p>
      ) : null}
      {corrected && onRebuild ? (
        <Button size="sm" icon="repeat" onClick={onRebuild}>
          Пересобрать письмо
        </Button>
      ) : null}
    </section>
  );
}
