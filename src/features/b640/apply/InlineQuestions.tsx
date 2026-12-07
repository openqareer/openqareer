import { useState, type ReactNode } from 'react';
import type { QuestionnaireQuestion } from '../../../../shared/applicationQuestionnaire';
import { Button } from '../kit';
import { choiceValues, toggleChoice } from './model/choiceModel';
import { answerOf, type AnswerDraft } from './model/formModel';

/** Столько вариантов видно сразу; остальные открывает «Ещё N». */
const SHORT = 3;
/** Длиннее этого списка нужен поиск: его даёт обычное поле выбора. */
const CHIPS_MAX = 20;

export interface InlineQuestionsProps {
  readonly questions: readonly QuestionnaireQuestion[];
  readonly draft: AnswerDraft;
  readonly onPick: (questionId: string, next: string) => void;
  /** Ответ не принят: поле остаётся открытым с причиной. */
  readonly isInvalid: (question: QuestionnaireQuestion) => boolean;
  /** Обычное поле вопроса: открывается по «Изменить» и пока ответа нет. */
  readonly field: (question: QuestionnaireQuestion) => ReactNode;
  readonly footer: ReactNode;
}

function questionTitle(question: QuestionnaireQuestion): string {
  return question.required ? `${question.text} *` : question.text;
}

interface ItemProps {
  readonly question: QuestionnaireQuestion;
  readonly value: string;
}

function Chips({ question, value, onPick }: ItemProps & Pick<InlineQuestionsProps, 'onPick'>) {
  const [all, setAll] = useState(false);
  const picked = choiceValues(value);
  const options = question.options ?? [];
  const shown = all ? options : options.filter((item, i) => i < SHORT || picked.includes(item));
  const rest = options.length - shown.length;
  return (
    <li className="ap-q">
      <b>{questionTitle(question)}</b>
      <div className="chips" role="group" aria-label={`Ваш ответ: ${question.text}`}>
        {shown.map((option, index) => (
          <button
            className="chip"
            type="button"
            id={index === 0 ? `qa-${question.id}` : undefined}
            key={option}
            aria-pressed={picked.includes(option)}
            onClick={() => onPick(question.id, toggleChoice(question, value, option))}
          >
            {option}
          </button>
        ))}
        {rest > 0 ? (
          <button className="chip is-more" type="button" onClick={() => setAll(true)}>
            {`Ещё ${rest}`}
          </button>
        ) : null}
      </div>
    </li>
  );
}

interface TextItemProps extends ItemProps {
  readonly invalid: boolean;
  readonly field: ReactNode;
}

/** Готовый ответ читается строкой; пока его нет или он правится — поле. */
function TextItem({ question, value, invalid, field }: TextItemProps) {
  const [editing, setEditing] = useState(false);
  if (editing || invalid || !value.trim()) {
    return (
      <li
        className="ap-q is-open"
        onFocus={() => setEditing(true)}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setEditing(false);
        }}
      >
        <ul>{field}</ul>
      </li>
    );
  }
  return (
    <li className="ap-q">
      <b>{questionTitle(question)}</b>
      <span>{value}</span>
      <Button
        variant="quiet"
        aria-label={`Изменить ответ: ${question.text}`}
        onClick={() => {
          setEditing(true);
          window.requestAnimationFrame(() => document.getElementById(`qa-${question.id}`)?.focus());
        }}
      >
        Изменить
      </Button>
    </li>
  );
}

/** g06s: вопросы работодателя карточками «ответ и Изменить», выбор — чипами. */
export function InlineQuestions(props: InlineQuestionsProps) {
  const { questions, draft, onPick, isInvalid, field, footer } = props;
  const chips = (question: QuestionnaireQuestion) =>
    question.kind === 'choice' &&
    (question.options?.length ?? 0) > 0 &&
    (question.options?.length ?? 0) <= CHIPS_MAX;
  return (
    <section className="lead" aria-labelledby="qb-title">
      <div className="ap-sec-h">
        <h2 id="qb-title">Вопросы работодателя</h2>
        {questions.some((question) => question.required) ? <span>* обязательные</span> : null}
      </div>
      <ul className="ap-qs">
        {questions.map((question) =>
          chips(question) && !isInvalid(question) ? (
            <Chips
              key={question.id}
              question={question}
              value={answerOf(draft, question.id)}
              onPick={onPick}
            />
          ) : (
            <TextItem
              key={question.id}
              question={question}
              value={answerOf(draft, question.id)}
              invalid={isInvalid(question)}
              field={field(question)}
            />
          ),
        )}
      </ul>
      {footer}
    </section>
  );
}
