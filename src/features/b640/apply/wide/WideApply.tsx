import { useEffect, useRef, type ReactNode } from 'react';
import type { formatCompensationCompact } from '../../../vacancies/vacancyCompensation';
import { Button, Icon, Link, PrimaryDemoted, StatusLine } from '../../kit';
import { buildNodePath } from '../../routes';
import { ApplyHero } from '../ApplyHero';
import { InlineApply, WideApplyView, type WideApplyKind } from '../inlineApply';
import { SentResult, useClosing } from '../ManualSendStep';
import { pending, useOpened, type MobileApplyProps } from '../MobileApply';
import type { ApplyHead, ApplyStep } from '../model/applyModel';
import type { ApplyApprovalState } from '../usePreviousLetter';
import './apply-wide.css';

export type WideApplyProps = MobileApplyProps & { readonly kind: WideApplyKind };

interface WideFrameProps {
  readonly head: ApplyHead;
  readonly vacancyId: string;
  readonly salary?: Parameters<typeof formatCompensationCompact>[0];
  readonly withText: boolean;
}

/** Крошка и шапка отклика; текст вакансии открывается здесь же. */
export function WideHead({ head, vacancyId, salary, withText }: WideFrameProps) {
  return (
    <>
      <Link className="ap-crumb" to={buildNodePath('v04', { vacancyId })}>
        <Icon name="left" />
        Вакансия
      </Link>
      <ApplyHero head={head} salary={salary} withText={withText} />
    </>
  );
}

/** «К письму» и «К анкете» из отправки ведут к блоку на странице. */
function useScrollToBlock(step: ApplyStep) {
  const root = useRef<HTMLDivElement>(null);
  const shown = useRef(step);
  useEffect(() => {
    const from = shown.current;
    if (from === step) return;
    shown.current = step;
    // Одобренное резюме само меняет шаг: страницу не двигаем.
    if (step === 'send' || (from === 'resume' && step === 'letter')) return;
    const block = root.current?.querySelector<HTMLElement>(`[data-block="${step}"]`);
    block?.scrollIntoView?.({ block: 'start' });
    block?.focus({ preventScroll: true });
  }, [step]);
  return root;
}

function SendButton({ props }: { readonly props: WideApplyProps }) {
  if (props.siteUrl) {
    return (
      <a
        className="btn is-primary is-lg"
        href={props.siteUrl}
        target="_blank"
        rel="noopener noreferrer"
        onClick={props.onApply}
      >
        <Icon name="out" />
        Откликнуться
      </a>
    );
  }
  const site = props.kind === 'site';
  const { approval } = props.letter;
  // Пока возвращается прежнее письмо, отклик не уходит.
  const restoring = (approval as ApplyApprovalState).previous?.busy === true;
  return (
    <Button
      variant="primary"
      icon={site ? 'out' : 'send'}
      disabled={!site && (!approval.saved || restoring)}
      onClick={props.onApply}
    >
      Откликнуться
    </Button>
  );
}

/** g06s: форму отправили на сайте — отклик отмечается одним нажатием. */
function MarkSent({
  vacancyId,
  applicationId,
}: {
  readonly vacancyId: string;
  readonly applicationId: string;
}) {
  const { closing, close } = useClosing(vacancyId);
  if (closing.kind === 'sent') return <SentResult applicationId={applicationId} />;
  return (
    <div className="ap-w-acts">
      <Button variant="quiet" busy={closing.kind === 'sending'} onClick={() => close('sent')}>
        Отметить отправленным
      </Button>
      {closing.kind === 'error' ? <StatusLine state="err" text={closing.text} /> : null}
    </div>
  );
}

export interface SiteSent {
  readonly vacancyId: string;
  readonly applicationId: string;
}

/** Карточка отправки до нажатия: кнопка и чего не хватает. */
function SendCard({
  props,
  sent,
}: {
  readonly props: WideApplyProps;
  readonly sent: SiteSent | null;
}) {
  const note = pending({ ...props, inline: false, onSite: props.kind === 'site' });
  return (
    <section className="ap-w-card ap-w-send" aria-label="Отправка" data-block="send">
      <SendButton props={props} />
      {note ? (
        <p className={note.warn ? 'ap-w-note is-warn' : 'ap-w-note'}>
          {note.warn ? <Icon name="warn" /> : null}
          <span>{note.text}</span>
        </p>
      ) : null}
      {sent ? <MarkSent {...sent} /> : null}
    </section>
  );
}

/** Ход отправки после нажатия — на всю ширину над колонками: у его состояний свои ряды кнопок. */
function Sending({ children }: { readonly children: ReactNode }) {
  const card = useRef<HTMLElement>(null);
  useEffect(() => {
    card.current?.scrollIntoView?.({ block: 'nearest' });
  }, []);
  return (
    <section
      className="ap-w-card ap-w-send is-open"
      aria-label="Отправка"
      data-block="send"
      ref={card}
    >
      {children}
    </section>
  );
}

function Block({ step, children }: { readonly step: ApplyStep; readonly children: ReactNode }) {
  return (
    <div className="ap-w-card" data-block={step} tabIndex={-1}>
      {children}
    </div>
  );
}

/**
 * Отклик одной страницей (g06, g06s): слева факты, письмо и вопросы, справа отправка и
 * резюме. Блоки — те же, что на 390; отправка идёт своими шагами, как на 390.
 */
export function WideApply({
  props,
  sent,
}: {
  readonly props: WideApplyProps;
  readonly sent: SiteSent | null;
}) {
  const root = useScrollToBlock(props.step);
  const sending = useOpened(props.step === 'send');
  return (
    <InlineApply.Provider value>
      <WideApplyView.Provider value={props.kind}>
        {sending ? <Sending>{props.sendBody}</Sending> : null}
        <div className="ap-w-grid" ref={root}>
          <PrimaryDemoted.Provider value>
            <div className="ap-w-col">
              {props.facts}
              <Block step="letter">{props.letterBody}</Block>
              {props.hasForm ? <Block step="form">{props.formBody}</Block> : null}
            </div>
          </PrimaryDemoted.Provider>
          <div className="ap-w-col is-side">
            {sending ? null : <SendCard props={props} sent={sent} />}
            <PrimaryDemoted.Provider value>
              <Block step="resume">{props.resumeBody}</Block>
            </PrimaryDemoted.Provider>
          </div>
        </div>
      </WideApplyView.Provider>
    </InlineApply.Provider>
  );
}
