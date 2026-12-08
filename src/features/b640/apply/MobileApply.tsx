import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useShell } from '../shell/ShellContext';
import { ActionDock, Button, Icon, PrimaryDemoted, type IconName } from '../kit';
import { MobileSheet } from './MobileSheet';
import { InlineApply } from './inlineApply';
import type { QuestionnaireState } from './FormStep';
import type { LetterScreenState } from '../../vacancies/vacancyLetterController';
import type { LetterVariantsState } from './useLetterVariants';
import type { ApplyStep } from './model/applyModel';
import { answerOf } from './model/formModel';
import { missingRequiredLine } from './model/phoneTexts';

const SHEET_TITLES: Readonly<Record<ApplyStep, string>> = {
  resume: 'Резюме под эту вакансию',
  letter: 'Письмо',
  form: 'Вопросы работодателя',
  send: 'Отправка',
};

export interface MobileApplyProps {
  readonly step: ApplyStep;
  readonly setStep: (step: ApplyStep) => void;
  readonly letter: LetterScreenState;
  readonly variants: LetterVariantsState;
  readonly questionnaire: QuestionnaireState;
  readonly resumeOk: boolean;
  readonly resumeSeen: boolean;
  /** Отклик отправляют на сайте работодателя. */
  readonly onSite: boolean;
  /** Сайт компании (g06s): письмо, анкета и резюме стоят на странице, а не листами. */
  readonly inline: boolean;
  /** Форма на сайте: главная кнопка открывает её, отметка об отправке — в листе под ней. */
  readonly siteUrl: string | null;
  /** Нажатие «Откликнуться»: по нему отклик встаёт в очередь. */
  readonly onApply: () => void;
  readonly hasForm: boolean;
  readonly facts: ReactNode;
  readonly letterBody: ReactNode;
  readonly resumeBody: ReactNode;
  readonly formBody: ReactNode;
  readonly sendBody: ReactNode;
}

/**
 * Какой лист открыт. Шаг меняют и сами блоки («Отправить» в письме, одобрение резюме):
 * лист идёт за шагом, а одобренное резюме возвращает на страницу.
 */
function useSheet(step: ApplyStep, setStep: (step: ApplyStep) => void) {
  const { search, panel } = useShell();
  const [open, setOpen] = useState(() => new URLSearchParams(search).has('step'));
  const [seen, setSeen] = useState(step);
  // Кнопка страницы, открывшая лист: фокус вернётся на неё и после смены листов.
  const opener = useRef<HTMLElement | null>(null);
  if (seen !== step) {
    setSeen(step);
    setOpen(!(seen === 'resume' && step === 'letter'));
  }
  return {
    // Панель консультанта или уведомлений стоит над страницей: лист ждёт, пока её закроют (k06).
    shown: open && !panel ? step : null,
    show: (next: ApplyStep) => {
      opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setStep(next);
      setSeen(next);
      setOpen(true);
    },
    close: () => {
      setOpen(false);
      window.requestAnimationFrame(() => opener.current?.focus());
    },
  };
}

interface RowProps {
  readonly icon: IconName;
  readonly title: string;
  readonly text?: string;
  readonly value?: string;
  readonly onOpen: () => void;
}

function Row({ icon, title, text, value, onOpen }: RowProps) {
  return (
    <li>
      <button type="button" className="ap-row" onClick={onOpen}>
        <Icon name={icon} />
        <span className="ap-row-t">
          <b>{title}</b>
          {text ? <span className="ap-row-s">{text}</span> : null}
        </span>
        {value ? <span className="ap-row-v">{value}</span> : null}
        <Icon name="right" />
      </button>
    </li>
  );
}

function Materials({ props, show }: { readonly props: MobileApplyProps; readonly show: (step: ApplyStep) => void }) {
  const { letter, variants, resumeOk } = props;
  const text = letter.draft.text.trim();
  const approved = Boolean(letter.approval.saved);
  return (
    <section className="ap-grp" aria-label="Письмо и резюме">
      <ul className="ap-list">
        <Row
          icon="mail"
          title={approved ? 'Письмо одобрено' : 'Письмо'}
          text={text || (letter.draft.error ? 'Письмо не собралось' : 'Собираем письмо…')}
          value={!approved && variants.total > 1 ? `${variants.index + 1} из ${variants.total}` : undefined}
          onOpen={() => show('letter')}
        />
        <Row
          icon="file"
          title="Резюме под эту вакансию"
          text={resumeOk ? 'Одобрено' : undefined}
          onOpen={() => show('resume')}
        />
      </ul>
    </section>
  );
}

function Questions({ props, show }: { readonly props: MobileApplyProps; readonly show: (step: ApplyStep) => void }) {
  const { form, draft } = props.questionnaire;
  if (!props.hasForm) return null;
  const questions = form?.questions ?? [];
  const required = questions.some((question) => question.required);
  return (
    <section className="ap-grp" aria-labelledby="ap-questions">
      <h2 id="ap-questions" className="ap-gh">
        Вопросы работодателя
        {required ? <span>* обязательные</span> : null}
      </h2>
      <ul className="ap-list">
        {questions.map((question) => (
          <li key={question.id}>
            <button type="button" className="ap-row is-q" onClick={() => show('form')}>
              <b>
                {question.text}
                {question.required ? ' *' : ''}
              </b>
              <span className="ap-row-v">{answerOf(draft, question.id)}</span>
              <Icon name="right" />
            </button>
          </li>
        ))}
        {questions.length === 0 ? (
          <Row icon="file" title="Анкета" onOpen={() => show('form')} />
        ) : null}
      </ul>
    </section>
  );
}

/** Чего не хватает до отправки: сервер принимает отклик только с одобренным письмом. */
export function pending(props: MobileApplyProps): { text: string; warn?: boolean } | null {
  if (props.inline) return null;
  if (props.onSite) return { text: 'Резюме и письмо вставьте в форму на сайте' };
  if (props.letter.approval.saved) {
    const { form, draft } = props.questionnaire;
    const missing = (form?.questions ?? []).filter(
      (question) => question.required && !answerOf(draft, question.id).trim(),
    );
    if (!missing.length) return null;
    return { text: missingRequiredLine(missing.map((question) => question.text)), warn: true };
  }
  return { text: props.resumeOk ? 'Осталось одобрить письмо' : 'Осталось одобрить письмо и резюме' };
}

/** g06s: блоки идут подряд, как в макете сайта компании. */
function InlineBlocks({ props }: { readonly props: MobileApplyProps }) {
  const root = useRef<HTMLDivElement>(null);
  const shown = useRef(props.step);
  // «К письму», «К анкете» из блоков и листа отправки ведут к блоку на странице.
  useEffect(() => {
    if (shown.current === props.step) return;
    shown.current = props.step;
    const block = root.current?.querySelector<HTMLElement>(`[data-block="${props.step}"]`);
    block?.scrollIntoView({ block: 'start' });
    block?.focus({ preventScroll: true });
  }, [props.step]);
  const block = (step: ApplyStep, body: ReactNode) => (
    <div className="ap-inline" data-block={step} tabIndex={-1}>
      {body}
    </div>
  );
  return (
    <PrimaryDemoted.Provider value>
      <InlineApply.Provider value>
        <div className="ap-blocks" ref={root}>
          {block('letter', props.letterBody)}
          {props.hasForm ? block('form', props.formBody) : null}
          {block('resume', props.resumeBody)}
        </div>
      </InlineApply.Provider>
    </PrimaryDemoted.Provider>
  );
}

function SendButton({ props, onSend }: { readonly props: MobileApplyProps; readonly onSend: () => void }) {
  if (props.siteUrl) {
    return (
      <a className="btn is-primary" href={props.siteUrl} target="_blank" rel="noopener noreferrer" onClick={onSend}>
        <Icon name="out" />
        Откликнуться
      </a>
    );
  }
  const blocked = !props.inline && !props.onSite && !props.letter.approval.saved;
  return (
    <Button variant="primary" icon={props.inline ? 'out' : 'send'} disabled={blocked} onClick={onSend}>
      Откликнуться
    </Button>
  );
}

/** Лист отправки после первого открытия не снимается: он помнит, что отклик уже уходит. */
export function useOpened(open: boolean): boolean {
  const [opened, setOpened] = useState(open);
  if (open && !opened) setOpened(true);
  return open || opened;
}

/** Окно отклика на 390 (g06): одна страница, письмо, резюме, анкета и отправка — листами. */
export function MobileApply(props: MobileApplyProps) {
  const { shown, show, close: leave } = useSheet(props.step, props.setStep);
  // Esc при открытом «Что поменять» закрывает его, а не лист письма.
  const close = props.variants.wishOpen ? () => {} : leave;
  const note = pending(props);
  const sendOpened = useOpened(shown === 'send');
  const apply = () => {
    props.onApply();
    show('send');
  };
  const sheet = (step: ApplyStep, body: ReactNode) => (
    <MobileSheet open={shown === step} title={SHEET_TITLES[step]} onClose={close}>
      {body}
    </MobileSheet>
  );
  return (
    <>
      {props.facts}
      {props.inline ? (
        <InlineBlocks props={props} />
      ) : (
        <>
          <Materials props={props} show={show} />
          <Questions props={props} show={show} />
        </>
      )}
      <ActionDock
        kind="auto"
        primary={
          <div className="ap-send">
            {note ? (
              <p className={note.warn ? 'ap-note is-warn' : 'ap-note'}>
                {note.warn ? <Icon name="warn" /> : null}
                <span>{note.text}</span>
              </p>
            ) : null}
            <SendButton props={props} onSend={apply} />
          </div>
        }
      />
      {props.inline ? null : (
        <>
          {sheet('letter', props.letterBody)}
          {sheet('resume', props.resumeSeen ? props.resumeBody : null)}
          {sheet('form', shown === 'form' ? props.formBody : null)}
        </>
      )}
      {sheet('send', sendOpened ? props.sendBody : null)}
    </>
  );
}
