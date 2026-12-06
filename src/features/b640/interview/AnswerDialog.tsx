import { useId, useState, type ReactNode } from 'react';
import type { StarStoryView } from '../../../../shared/starStories';
import { Button, Dialog, Icon, StatusLine } from '../kit';
import type { PrepRow } from './model/prepModel';

/** Предел текста одного ответа на сервере (`starPrepValidation`). */
const ANSWER_MAX = 2000;
const OWN = 'own';

/** Набранное в окне: переживает смену вида (окно ↔ карточка 390) при повороте телефона. */
export interface AnswerDraft {
  picked?: string;
  text?: string;
}

export interface AnswerDialogProps {
  readonly question: PrepRow | null;
  readonly stories: readonly StarStoryView[];
  readonly saving: boolean;
  readonly error: string | null;
  readonly onPick: (story: StarStoryView) => void;
  readonly onWrite: (text: string) => void;
  readonly onClose: () => void;
  /** 390 (макет g24a): вопрос и варианты — карточкой на месте подготовки, не окном. */
  readonly inline?: boolean;
  readonly draft?: AnswerDraft;
}

function StoryList(props: {
  readonly stories: readonly StarStoryView[];
  readonly picked: string;
  readonly onPick: (id: string) => void;
}) {
  const name = useId();
  const options = [
    ...props.stories.map(({ id, title }) => ({ id, title })),
    { id: OWN, title: 'Написать свой ответ' },
  ];
  return (
    <ul className="rows">
      {options.map((item) => (
        <li className="row" key={item.id}>
          <label className="vt-opt">
            <input
              type="radio"
              name={name}
              checked={props.picked === item.id}
              onChange={() => props.onPick(item.id)}
            />
            <span className="vt-opt-t">{item.title}</span>
          </label>
        </li>
      ))}
    </ul>
  );
}

function OwnAnswer(props: {
  readonly text: string;
  readonly empty: boolean;
  readonly onText: (text: string) => void;
}) {
  const id = useId();
  return (
    <div className="pf-f">
      <label htmlFor={id}>Ваш ответ</label>
      <textarea
        id={id}
        value={props.text}
        maxLength={ANSWER_MAX}
        aria-invalid={props.empty ? true : undefined}
        aria-describedby={props.empty ? `${id}-err` : undefined}
        onChange={(event) => props.onText(event.currentTarget.value)}
      />
      {props.empty ? (
        <small className="is-err" id={`${id}-err`}>
          <Icon name="warn" />
          Напишите ответ
        </small>
      ) : null}
    </div>
  );
}

function useDraft(draft: AnswerDraft | undefined, first: string) {
  const [picked, setPickedState] = useState(draft?.picked ?? first);
  const [text, setTextState] = useState(draft?.text ?? '');
  const setPicked = (id: string) => {
    if (draft) draft.picked = id;
    setPickedState(id);
  };
  const setText = (value: string) => {
    if (draft) draft.text = value;
    setTextState(value);
  };
  return { picked, setPicked, text, setText };
}

/** «Подготовить ответ»: пример из ваших историй или ответ своими словами. */
export function AnswerDialog(props: AnswerDialogProps) {
  const usable = props.stories.filter((story) => story.sourceFactIds.length > 0);
  const { picked, setPicked, text, setText } = useDraft(props.draft, usable[0]?.id ?? OWN);
  const [tried, setTried] = useState(false);
  const story = usable.find((item) => item.id === picked) ?? null;
  const empty = !text.trim();
  function save() {
    if (story) return props.onPick(story);
    setTried(true);
    if (!empty) props.onWrite(text);
  }
  const footer = (
    <>
      <Button variant="primary" disabled={props.saving} onClick={save}>
        {story ? 'Взять пример' : 'Сохранить ответ'}
      </Button>
      <Button variant="quiet" onClick={props.onClose}>
        Отмена
      </Button>
    </>
  );
  const body = (
    <>
      {usable.length > 0 ? <StoryList stories={usable} picked={picked} onPick={setPicked} /> : null}
      {story ? null : <OwnAnswer text={text} empty={tried && empty} onText={setText} />}
      {props.error ? <StatusLine state="err" text={props.error} /> : null}
    </>
  );
  const title = props.question?.title ?? '';
  if (props.inline) return <InlineAnswer title={title} footer={footer} body={body} />;
  return (
    <Dialog open={props.question !== null} onClose={props.onClose} title={title} footer={footer}>
      {body}
    </Dialog>
  );
}

function InlineAnswer(props: {
  readonly title: string;
  readonly body: ReactNode;
  readonly footer: ReactNode;
}) {
  return (
    <section className="lead iv-answer" aria-labelledby="iv-answer-title">
      <h2 className="lead-title is-long" id="iv-answer-title">
        {props.title}
      </h2>
      {props.body}
      <div className="actions">{props.footer}</div>
    </section>
  );
}
