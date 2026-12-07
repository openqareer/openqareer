import { useId, useState, type FormEvent, useEffect, useRef } from 'react';
import { addManualExperienceFact } from '../../../../resume/experienceFactApi';
import type { ReqLine } from './fitModel';

const STORE = 'oq_b640_gap_no';
const MAX_ANSWER = 1_000;

function declined(key: string): boolean {
  try {
    return window.localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function remember(key: string): void {
  try {
    window.localStorage.setItem(key, '1');
  } catch {
    // Хранилище закрыто: вопрос просто вернётся в следующий раз.
  }
}

function AnswerForm({
  question,
  onCancel,
  onSaved,
}: {
  readonly question: string;
  readonly onCancel: () => void;
  readonly onSaved: () => void;
}) {
  const [text, setText] = useState('');
  const [state, setState] = useState<'idle' | 'saving' | 'failed'>('idle');
  const [key] = useState(() => crypto.randomUUID());
  const field = useRef<HTMLTextAreaElement>(null);
  // Поле открывает кнопка «Да, расскажу»: фокус переходит к ответу.
  useEffect(() => field.current?.focus(), []);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setState('saving');
    addManualExperienceFact({ statement: text.trim(), idempotencyKey: key }).then(onSaved, () =>
      setState('failed'),
    );
  };
  return (
    <form onSubmit={submit}>
      <textarea
        ref={field}
        aria-label={question}
        rows={3}
        maxLength={MAX_ANSWER}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      {state === 'failed' ? <p role="alert">Не удалось сохранить. Повторите.</p> : null}
      <div className="vc2-foot">
        <button className="btn" type="submit" disabled={!text.trim() || state === 'saving'}>
          Записать в профиль
        </button>
        <button className="btn is-quiet" type="button" onClick={onCancel}>
          Отмена
        </button>
      </div>
    </form>
  );
}

export interface GapQuestionProps {
  readonly vacancyId: string;
  readonly gap: ReqLine;
  /** Ответ записан в профиль: совпадение пересчитывается. */
  readonly onAnswered: () => void;
}

/** Вопрос по пробелу: «Да, расскажу» пишет факт в профиль, «Нет» убирает вопрос. */
export function GapQuestion({ vacancyId, gap, onAnswered }: GapQuestionProps) {
  const storeKey = `${STORE}:${vacancyId}:${gap.text}`;
  const [step, setStep] = useState<'ask' | 'tell' | 'gone'>(() =>
    declined(storeKey) ? 'gone' : 'ask',
  );
  const id = useId();
  const question = `Есть у вас такой опыт: «${gap.text}»?`;
  if (step === 'gone') return null;
  return (
    <div className="vc2-ask" role="group" aria-labelledby={id}>
      <p id={id}>{question}</p>
      {step === 'tell' ? (
        <AnswerForm
          question={question}
          onCancel={() => setStep('ask')}
          onSaved={() => {
            setStep('gone');
            onAnswered();
          }}
        />
      ) : (
        <div className="vc2-foot">
          <button className="btn" type="button" onClick={() => setStep('tell')}>
            Да, расскажу
          </button>
          <button
            className="btn is-quiet"
            type="button"
            onClick={() => {
              remember(storeKey);
              setStep('gone');
            }}
          >
            Нет
          </button>
        </div>
      )}
    </div>
  );
}
