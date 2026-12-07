import { useEffect, useRef, useState } from 'react';
import type { InterviewDebriefView } from '../../../../server/domain/interviewDebriefView';
import { Button, StatusLine } from '../kit';
import { saveEmployerFeedback } from './data/debriefApi';

const MAX_LENGTH = 2_000;

const quoted = (text: string) => (text.startsWith('«') ? text : `«${text}»`);

function FeedbackForm(props: {
  readonly responseId: string;
  readonly initial: string;
  readonly onSaved: (view: InterviewDebriefView) => void;
  readonly onClose: () => void;
}) {
  const [draft, setDraft] = useState(props.initial);
  const [state, setState] = useState<'idle' | 'saving' | 'failed'>('idle');
  const field = useRef<HTMLTextAreaElement>(null);
  // Поле открыли кнопкой — курсор сразу в нём.
  useEffect(() => field.current?.focus(), []);
  async function save() {
    setState('saving');
    try {
      props.onSaved(await saveEmployerFeedback(props.responseId, draft.trim()));
      props.onClose();
    } catch {
      setState('failed');
    }
  }
  return (
    <>
      <div className="field">
        <textarea
          aria-labelledby="db-feedback"
          ref={field}
          maxLength={MAX_LENGTH}
          value={draft}
          onChange={(event) => setDraft(event.currentTarget.value)}
        />
      </div>
      {state === 'failed' ? (
        <StatusLine state="err" text="Отзыв не сохранился. Попробуйте ещё раз." />
      ) : null}
      <div className="actions">
        <Button
          disabled={state === 'saving' || draft.trim() === props.initial}
          onClick={() => void save()}
        >
          Сохранить
        </Button>
        <button className="btn is-quiet" type="button" onClick={props.onClose}>
          Отмена
        </button>
      </div>
    </>
  );
}

/** «Отзыв работодателя»: показ и правка на месте. Пустая строка стирает отзыв. */
export function EmployerFeedback(props: {
  readonly responseId: string;
  readonly text: string | null;
  readonly onSaved: (view: InterviewDebriefView) => void;
}) {
  const [editing, setEditing] = useState(false);
  const { text } = props;
  return (
    <section className="mod iv-feedback" aria-labelledby="db-feedback">
      <h3 className="mod-title" id="db-feedback">
        Отзыв работодателя
      </h3>
      {editing ? (
        <FeedbackForm
          responseId={props.responseId}
          initial={text ?? ''}
          onSaved={props.onSaved}
          onClose={() => setEditing(false)}
        />
      ) : (
        <>
          {text ? <p>{quoted(text)}</p> : null}
          <div className="actions">
            <button className="btn is-quiet" type="button" onClick={() => setEditing(true)}>
              {text ? 'Изменить' : 'Добавить отзыв'}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
