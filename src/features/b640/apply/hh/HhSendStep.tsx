import { useEffect, useRef, useState } from 'react';
import type { HhFormAnswer } from '../../../../../shared/hhCandidateSession';
import { pluralRu } from '../../../../../shared/pluralRu';
import { grantAccountCapabilityConsent } from '../../../account/accountCapabilityConsentApi';
import { CAPABILITY_CONSENT_CURRENT_VERSION } from '../../../legal/capabilityConsents';
import { ConsentDialog, useAction } from '../../account/consentParts';
import { Button, Dialog, Icon, Link, ResultLine, StatusLine, useToast } from '../../kit';
import { hhConfirmLine } from '../model/phoneTexts';
import { HhAlready, HhAsks, HhFormSent, HhSending, HhSignIn } from './HhPhoneStates';
import { buildNodePath } from '../../routes';
import { UNKNOWN_VACANCY_TITLE, type ApplyHead } from '../model/applyModel';
import { showHhCaptcha, showHhResponse } from './hhDesktop';
import { HhResumeEdits } from './HhResumeEdits';
import { HhResumeSheet } from './HhResumeSheet';
import { useHhResumeEdits } from './useHhResumeEdits';
import { elapsedLabel, QUESTION_TEXT, uniqueResumeTitle, type HhSendQuestion } from './hhSendModel';
import { useHhApply, type HhApplyControls, type HhApplyInput } from './useHhApply';
import { WithHhResumes } from './sharedHhResumes';
import type { HhResumesState } from './useHhResumes';
import { useStateCopy } from '../wide/useStateCopy';

export interface HhSendStepProps {
  /** Вакансия платформы: с ней сверяются резюме hh.ru (B678). */
  readonly vacancyId: string;
  /** Номер вакансии на hh.ru из её ссылки. */
  readonly hhVacancyId: string;
  readonly head: ApplyHead;
  readonly applicationId: string;
  readonly approvedLabel: string;
  readonly letterText: string;
  readonly onSent: () => Promise<void>;
  /** a01: название письма открывает шаг «Письмо». */
  readonly onLetter: () => void;
  /** К шагу «Резюме»: там создаётся резюме hh.ru под вакансию. */
  readonly onResume?: () => void;
  /** B641: анкета вакансии, если её вопросы прочитаны. */
  readonly form: HhSendForm | null;
  readonly onForm: HhApplyInput['onForm'];
  /** o04: «Отправить отклик с анкетой» — сразу спросить подтверждение. */
  readonly askNow?: boolean;
  readonly onAsked?: () => void;
}

export interface HhSendForm {
  readonly answered: number;
  readonly complete: boolean;
  /** Ответы одним текстом для вставки. */
  readonly answersText: string;
  readonly answers: readonly HhFormAnswer[];
  readonly onSubmitted: () => void;
  /** Ответ на вопрос hh.ru о показе резюме. */
  readonly visibilityAgreed: boolean;
  readonly askVisibility: () => void;
  readonly open: () => void;
}

interface PartsProps {
  readonly props: HhSendStepProps;
  readonly resumes: HhResumesState;
}

/** Что уйдёт в отклике (a01): у резюме нет отметки правок — их разбор открывается из листа выбора. */
function Parts({ props, resumes }: PartsProps) {
  const selected = resumes.snapshot?.selected ?? null;
  return (
    <ul className="rows exp-rows ap-parts" aria-label="Что уйдёт в отклике">
      <li className="row">
        <div>
          <button className="row-title ap-pick" type="button" onClick={props.onLetter}>
            Письмо · {props.approvedLabel}
          </button>
          <p className="ap-lines">{props.letterText}</p>
        </div>
        <span className="tag ok">готово</span>
      </li>
      <li className="row">
        <div>
          <button className="row-title ap-pick" type="button" onClick={resumes.openPicker}>
            {selected ? `Резюме hh.ru «${selected.title}»` : 'Выбрать резюме hh.ru'}
          </button>
        </div>
        {selected ? <span className="tag ok">готово</span> : null}
      </li>
      {props.form ? (
        <li className="row">
          <div>
            <button className="row-title ap-pick" type="button" onClick={props.form.open}>
              {`${pluralRu(props.form.answered, ['ответ', 'ответа', 'ответов'])} анкеты`}
            </button>
          </div>
          {props.form.complete ? <span className="tag ok">готово</span> : null}
        </li>
      ) : null}
    </ul>
  );
}

/** B641: вопросы анкеты не прочитались — кандидат отвечает в окне hh.ru, отклик отметится сам. */
function FormNeeded({ answersText }: { readonly answersText: string }) {
  const toast = useToast();
  const copy = () => {
    void Promise.resolve()
      .then(() => navigator.clipboard.writeText(answersText))
      .then(() => toast.show({ text: 'Ответы скопированы' }))
      .catch(() => toast.show({ text: 'Не получилось скопировать' }));
  };
  return (
    <>
      <StatusLine state="err" text="Не отправлен · работодатель просит анкету" />
      <div className="actions">
        {answersText ? (
          <Button variant="primary" icon="copy" onClick={copy}>
            Скопировать ответы
          </Button>
        ) : null}
        <Button icon="out" onClick={() => void showHhResponse()}>
          Открыть окно hh.ru
        </Button>
      </div>
    </>
  );
}

/** Вопрос hh.ru до отклика: ответ кандидата на месте, отклик уходит снова с ним. */
function HhQuestion({ about, apply }: { readonly about: HhSendQuestion; readonly apply: HhApplyControls }) {
  const { text, yes } = QUESTION_TEXT[about];
  return (
    <>
      <StatusLine state="err" text={`Не отправлен · ${text}`} />
      <div className="actions">
        <Button variant="primary" icon="send" onClick={apply.agree}>
          {yes}
        </Button>
        <Button onClick={apply.cancel}>Отмена</Button>
      </div>
    </>
  );
}

/** g06z на 390: отмеченный вопрос уходит главной кнопкой тем же вызовом, что и «да» на компьютере. */
function useTick(apply: HhApplyControls) {
  const [ticked, setTicked] = useState<HhSendQuestion | null>(null);
  const mobile = useStateCopy();
  const about = apply.state.kind === 'question' ? apply.state.about : null;
  // Невидимая на широком экране галочка согласия не даёт.
  const checked = mobile && about !== null && ticked === about;
  useEffect(() => {
    if (about === null) setTicked(null);
  }, [about]);
  return {
    checked,
    set: (value: boolean) => setTicked(value ? about : null),
    submit: () => {
      setTicked(null);
      if (checked) apply.agree();
      else apply.ask();
    },
  };
}

interface OutcomeProps {
  readonly apply: HhApplyControls;
  readonly resumes: HhResumesState;
  readonly responsePath: string;
  readonly props: HhSendStepProps;
  readonly tick: ReturnType<typeof useTick>;
}

const SENT_TEXT = {
  sent: 'Отклик отправлен на hh.ru',
  questionnaire: 'Отклик отправлен · работодатель просит заполнить анкету на hh.ru',
  already: 'Вы уже откликнулись на hh.ru',
} as const;

function isSent(kind: string): kind is keyof typeof SENT_TEXT {
  return Object.hasOwn(SENT_TEXT, kind);
}

function Outcome({ apply, resumes, responsePath, props, tick }: OutcomeProps) {
  const { state } = apply;
  const mobile = useStateCopy();
  if (state.kind === 'sending') {
    if (mobile) return <HhSending text={`Ждём ответа hh.ru · ${state.seconds} с`} />;
    return <StatusLine state="wait" text={`Ждём ответа hh.ru · ${elapsedLabel(state.seconds)}`} />;
  }
  if (state.kind === 'signin') {
    // На 390 вход возвращает шаг к отправке: после него снова есть «Отправить отклик».
    if (mobile) return <HhSignIn onSignIn={() => { apply.cancel(); resumes.signIn(); }} />;
    const signIn = (
      <button className="res-act" type="button" onClick={resumes.signIn}>
        Войти в hh.ru
      </button>
    );
    return <StatusLine state="err" text="Не отправлен · нужен вход в hh.ru" action={signIn} className="ap-signin" />;
  }
  if (state.kind === 'form') {
    return <FormNeeded answersText={props.form?.answersText ?? ''} />;
  }
  if (state.kind === 'question') {
    if (!mobile) return <HhQuestion about={state.about} apply={apply} />;
    return <HhAsks agreed={apply.agreed} about={state.about} ticked={tick.checked} onTick={tick.set} />;
  }
  if (state.kind === 'error') {
    const open = (
      <button className="res-act" type="button" onClick={() => void (state.captcha ? showHhCaptcha() : showHhResponse())}>
        Открыть окно hh.ru
      </button>
    );
    return <StatusLine state="err" text={state.text} action={state.inWindow ? open : undefined} />;
  }
  if (!isSent(state.kind)) return null;
  if (mobile && state.kind === 'already') return <HhAlready path={responsePath} />;
  return (
    <>
      <ResultLine
        text={SENT_TEXT[state.kind]}
      />
      {mobile && state.kind === 'sent' && props.form?.complete ? <HhFormSent answers={props.form.answered} /> : null}
      <div className={state.kind === 'already' ? 'actions ap-state is-link' : 'actions'}>
        <Link className="btn is-primary" to={responsePath}>
          <Icon name="right" />К отклику
        </Link>
      </div>
    </>
  );
}

function ConfirmDialog({ apply, title, summary }: { apply: HhApplyControls; title: string; summary: string }) {
  const mobile = useStateCopy();
  const footer = (
    <>
      <Button onClick={apply.cancel}>Отмена</Button>
      <Button variant="primary" icon="send" onClick={apply.confirm}>
        Отправить
      </Button>
    </>
  );
  return (
    <>
      <Dialog className="hh-ask" open={apply.state.kind === 'confirm'} onClose={apply.cancel} title="Отправить отклик на hh.ru?" footer={footer}>
        <p>{mobile ? summary : `Отклик на «${title}» уйдёт от вашего имени из вашего входа в hh.ru.`}</p>
      </Dialog>
      <MandateDialog apply={apply} />
    </>
  );
}

/** B787: поручение спрашивают один раз — с первым откликом; после согласия отклик уходит дальше. */
function MandateDialog({ apply }: { readonly apply: HhApplyControls }) {
  const { busy, failed, run } = useAction(apply.confirm);
  return (
    <ConsentDialog
      capability="actions_on_behalf"
      open={apply.state.kind === 'mandate'}
      busy={busy}
      failed={failed}
      onGrant={() =>
        run(() => grantAccountCapabilityConsent('actions_on_behalf', CAPABILITY_CONSENT_CURRENT_VERSION.actions_on_behalf))
      }
      onClose={apply.cancel}
    />
  );
}

function useStepApply(props: HhSendStepProps, { snapshot }: HhResumesState): HhApplyControls {
  const apply = useHhApply({
    vacancyId: props.hhVacancyId,
    cardId: props.vacancyId,
    resumeId: snapshot?.selected?.id ?? null,
    vacancyTitle: props.head.title === UNKNOWN_VACANCY_TITLE ? undefined : props.head.title,
    letter: props.letterText,
    employer: props.head.company,
    applicationId: props.applicationId,
    uniqueResumeTitle: uniqueResumeTitle(snapshot),
    onSent: props.onSent,
    onForm: props.onForm,
    ...(props.form ? { answers: props.form.answers, onFormSent: props.form.onSubmitted, visibilityAgreed: props.form.visibilityAgreed, onVisibility: props.form.askVisibility } : {}),
  });
  useAskNow(props, Boolean(snapshot?.selected), apply);
  return apply;
}

/** Окно подтверждения открывается один раз, когда резюме известно. */
function useAskNow({ askNow, onAsked }: HhSendStepProps, ready: boolean, apply: HhApplyControls): void {
  const ask = useRef(apply.ask);
  ask.current = apply.ask;
  useEffect(() => {
    if (!askNow || !ready) return;
    ask.current();
    onAsked?.();
  }, [askNow, ready, onAsked]);
}

/** Лист выбора резюме на «Отправке». */
function SendSheet({
  resumes,
  resumeId,
  onReview,
  onResume,
}: {
  readonly resumes: HhResumesState;
  readonly resumeId: string | null;
  readonly onReview: (optimize: boolean) => void;
  readonly onResume: (() => void) | undefined;
}) {
  return (
    <HhResumeSheet
      picker={resumes.picker}
      currentId={resumeId}
      saving={resumes.saving}
      onClose={resumes.closePicker}
      onSignIn={resumes.signIn}
      onRetry={resumes.openPicker}
      onChoose={(item, optimize) => resumes.choose(item, () => onReview(optimize))}
      onCreate={onResume ? (item) => resumes.choose(item, onResume) : undefined}
      copyId={resumes.snapshot?.copy?.copyId}
    />
  );
}

/** Шаг «Отправка» в приложении (a01): отклик через hh.ru от имени кандидата после подтверждения. */
export function HhSendStep(props: HhSendStepProps) {
  return (
    <WithHhResumes vacancyId={props.vacancyId}>
      {(resumes) => <HhSend props={props} resumes={resumes} />}
    </WithHhResumes>
  );
}

function HhSend({ props, resumes }: { readonly props: HhSendStepProps; readonly resumes: HhResumesState }) {
  const { edits, loading: editsLoading } = useHhResumeEdits(props.vacancyId, resumes.snapshot);
  const [reviewing, setReviewing] = useState(false);
  const selected = resumes.snapshot?.selected;
  const resumeId = selected?.id ?? null;
  const apply = useStepApply(props, resumes);
  const tick = useTick(apply);
  const mobile = useStateCopy();
  const summary = hhConfirmLine(selected?.title, props.form?.answered ?? 0);
  // g06z: пока hh.ru просит вход, на 390 главной кнопки выше нет.
  const signingIn = mobile && apply.state.kind === 'signin';
  const sent = isSent(apply.state.kind);
  const responsePath = buildNodePath('o01c', { responseId: props.applicationId });
  if (reviewing && editsLoading) return <StatusLine state="wait" text="Готовим правки" />;
  if (reviewing && selected && edits.length > 0) {
    return <HhResumeEdits resumeId={selected.id} resumeTitle={selected.title} edits={edits} onBack={() => setReviewing(false)} />;
  }
  return (
    <section className="lead" aria-labelledby="w-title">
      <h2 className="lead-title is-long" id="w-title">
        Всё одобрено — можно отправлять
      </h2>
      <Parts props={props} resumes={resumes} />
      {sent ? null : (
        <div className="actions">
          {signingIn ? null : (
            <Button variant="primary" icon="send" busy={apply.state.kind === 'sending'} disabled={!resumeId || resumes.loading} onClick={tick.submit}>
              Отправить отклик
            </Button>
          )}
          <a className="btn m-ico" href={props.head.url ?? undefined} target="_blank" rel="noopener noreferrer">
            <Icon name="out" />
            Вакансия на hh.ru
          </a>
        </div>
      )}
      <Outcome apply={apply} resumes={resumes} responsePath={responsePath} props={props} tick={tick} />
      <ConfirmDialog apply={apply} title={props.head.title} summary={summary} />
      <SendSheet resumes={resumes} resumeId={resumeId} onReview={setReviewing} onResume={props.onResume} />
    </section>
  );
}
