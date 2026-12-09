import { createPortal } from 'react-dom';
import { useContext, useId, useState, type ReactNode } from 'react';
import { hhSectionsRead, type HhResumeSections } from '../../../../../shared/hhCandidateSession';
import { isPositionTerms } from '../../../../../shared/hhPositionTerms';
import { isTauriEnvironment } from '../../../../services/desktop/desktopBridge';
import { Button, Link, SegControl, StatusLine } from '../../kit';
import { buildNodePath } from '../../routes';
import { HhResumeSelect } from '../HhResumeSelect';
import { WideApplyView } from '../inlineApply';
import { useResumePeek } from '../wide/useResumePeek';
import { editsWord, HhEditsList } from './HhResumeEdits';
import { HhResumeSheet } from './HhResumeSheet';
import { showHhCaptcha } from './hhDesktop';
import { useHhHiddenCopy, useHhMissing, type HhHiddenCopy } from './useHhHiddenCopy';
import { useHhResumeEdits, type HhResumeEditsState } from './useHhResumeEdits';
import { WithHhResumes } from './sharedHhResumes';
import type { HhResumesState } from './useHhResumes';

export interface HhResumeStepProps {
  readonly vacancyId: string;
  /** Должность вакансии: ею называется резюме под вакансию. */
  readonly vacancyTitle: string;
  readonly confirmed: boolean;
  readonly onConfirm: () => void;
  /** Полоса действия страницы (макет o03, от 768); без неё кнопка стоит под резюме. */
  readonly dock: HTMLElement | null;
}

function Section({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  const id = useId();
  return (
    <section className="hh2-sec" aria-labelledby={id}>
      <h3 className="mod-title" id={id}>
        {title}
      </h3>
      {children}
    </section>
  );
}

function Text({ text }: { readonly text: string }) {
  return (
    <p className="hh2-now">
      {text.split('\n').map((line, index) => (
        <span className="hh2-line" key={`${index}-${line.slice(0, 16)}`}>
          {line}
        </span>
      ))}
    </p>
  );
}

/** Резюме так, как его прочитали на hh.ru. */
function ResumeContent({ sections }: { readonly sections: HhResumeSections }) {
  return (
    <>
      <Section title="Должность">
        <Text text={sections.title} />
      </Section>
      <Section title="Опыт по местам">
        <ul className="hh2-rows">
          {sections.places.map((place, index) => (
            <li className="hh2-r" key={`${index}-${place.employer}`}>
              <p className="hh2-place">
                {[place.employer, place.title, place.period].filter(Boolean).join(' · ')}
              </p>
              {place.text ? <Text text={place.text} /> : null}
            </li>
          ))}
        </ul>
      </Section>
      {sections.skills.length > 0 ? (
        <Section title="Навыки">
          <Text text={sections.skills.join(', ')} />
        </Section>
      ) : null}
      {sections.about && !isPositionTerms(sections.about) ? (
        <Section title="О себе">
          <Text text={sections.about} />
        </Section>
      ) : null}
    </>
  );
}

function NotRead({ onRetry }: { readonly onRetry: () => void }) {
  return (
    <StatusLine
      state="err"
      text="Резюме hh.ru не прочиталось"
      action={
        isTauriEnvironment() ? (
          <Button size="sm" onClick={onRetry}>
            Повторить
          </Button>
        ) : undefined
      }
    />
  );
}

/** B787: сверка с вакансией и ход создания резюме под неё. */
function CopyStatus({
  copy,
  missing,
  ready,
}: {
  readonly copy: HhHiddenCopy;
  readonly missing: readonly string[];
  readonly ready: boolean;
}) {
  const { state } = copy;
  if (state.kind === 'running') return <StatusLine state="wait" text={state.text} />;
  if (state.kind === 'failed') {
    const open = (
      <button className="res-act" type="button" onClick={() => void showHhCaptcha()}>
        Открыть окно hh.ru
      </button>
    );
    return <StatusLine state="err" text={state.text} action={state.window ? open : undefined} />;
  }
  if (ready) return <StatusLine state="ok" text="Создано под вакансию, на hh.ru не видно никому" />;
  return missing.length > 0 ? (
    <StatusLine state="err" text={`Не хватает: ${missing.join(', ')}`} />
  ) : null;
}

function EditsStatus({
  loading,
  failed,
  closed,
  retry,
}: {
  readonly loading: boolean;
  readonly failed: boolean;
  readonly closed: boolean;
  readonly retry: () => void;
}) {
  if (loading) return <StatusLine state="wait" text="Готовим правки" />;
  if (closed) {
    return (
      <>
        <StatusLine state="err" text="Вакансия закрыта на hh.ru" />
        <Link className="btn" to={buildNodePath('s07')}>
          К подборке
        </Link>
      </>
    );
  }
  if (!failed) return null;
  return (
    <StatusLine
      state="err"
      text="Правки под вакансию не подготовились."
      action={
        <button className="res-act" type="button" onClick={retry}>
          Повторить
        </button>
      }
    />
  );
}

/** B787: пока список резюме hh.ru не пришёл, колонка не пустая: идёт чтение или оно не удалось. */
function ResumesStatus({ resumes }: { readonly resumes: HhResumesState }) {
  if (resumes.snapshot) return null;
  if (resumes.loading) return <StatusLine state="wait" text="Читаем резюме hh.ru" />;
  return resumes.failed ? <StatusLine state="err" text="Резюме hh.ru не загрузились." /> : null;
}

interface ResumeBodyProps {
  readonly resumes: HhResumesState;
  readonly edits: HhResumeEditsState;
  readonly copy: HhHiddenCopy;
  readonly missing: readonly string[];
  readonly copyReady: boolean;
  /** Выбранное резюме можно править на hh.ru. */
  readonly canWrite: boolean;
}

function ResumeBody({
  resumes,
  edits: { edits, loading, failed, closed, retry },
  copy,
  missing,
  copyReady,
  canWrite,
  sheet,
}: ResumeBodyProps & { readonly sheet: ReactNode }) {
  const selected = resumes.snapshot?.selected ?? null;
  const read = selected !== null && hhSectionsRead(selected.sections) ? selected.sections : null;
  const running = copy.state.kind === 'running';
  const wide = useContext(WideApplyView) !== null;
  const untitled = wide ? 'Резюме под эту вакансию' : 'Резюме';
  return (
    <>
      <div className="lead-head">
        <h2 className="lead-title is-long" id="rs-title">
          {edits.length > 0 ? `${editsWord(edits.length)} под эту вакансию` : untitled}
        </h2>
      </div>
      {resumes.snapshot && !running ? (
        <HhResumeSelect
          resumes={resumes.snapshot.resumes}
          selectedId={selected?.id ?? null}
          reading={resumes.loading}
          onPick={resumes.pick}
        />
      ) : null}
      <ResumesStatus resumes={resumes} />
      <CopyStatus copy={copy} missing={missing} ready={copyReady} />
      {selected && !read && !resumes.loading ? <NotRead onRetry={resumes.reread} /> : null}
      {running ? null : (
        <EditsStatus loading={loading} failed={failed} closed={closed} retry={retry} />
      )}
      {selected && edits.length > 0 ? (
        <HhEditsList
          key={selected.id}
          resumeId={selected.id}
          resumeTitle={selected.title}
          edits={edits}
          canWrite={canWrite && !running}
        />
      ) : null}
      {read ? sheet : null}
    </>
  );
}

interface ActionsProps {
  readonly resumes: HhResumesState;
  readonly copy: HhHiddenCopy;
  /** Выбранное резюме не подходит: предлагается резюме под вакансию. */
  readonly offer: boolean;
  /** Копия этой вакансии начата и не готова: ею не откликаемся. */
  readonly unfinished: boolean;
  readonly confirmed: boolean;
  readonly onConfirm: () => void;
}

/** v2: всё на одной странице, поэтому вместо «К письму» — состояние одобрения. */
function confirmLabel(wide: boolean, confirmed: boolean, selected: boolean): string {
  if (confirmed) return wide ? 'Резюме одобрено' : 'К письму';
  return selected || wide ? 'Одобрить резюме' : 'К письму';
}

function StepActions({ resumes, copy, offer, unfinished, confirmed, onConfirm }: ActionsProps) {
  const wide = useContext(WideApplyView) !== null;
  const selected = resumes.snapshot?.selected ?? null;
  if (!selected && !resumes.loading && isTauriEnvironment()) {
    return (
      <Button variant="primary" onClick={resumes.openPicker}>
        Выбрать резюме hh.ru
      </Button>
    );
  }
  const running = copy.state.kind === 'running';
  const failed = copy.state.kind === 'failed' ? copy.state : null;
  const create = (offer || unfinished || failed !== null) && failed?.retry !== false;
  const make = create ? (
    <Button
      variant="primary"
      busy={running}
      disabled={running || resumes.loading}
      onClick={copy.create}
    >
      {failed ? 'Повторить' : unfinished ? 'Продолжить создание' : 'Создать резюме под вакансию'}
    </Button>
  ) : null;
  return (
    <>
      {/* v2: в узкой колонке «Создать» стоит своим рядом над одобрением. */}
      {make && wide ? <div className="actions">{make}</div> : make}
      {unfinished ? null : (
        <Button
          variant={create ? 'quiet' : 'primary'}
          icon="check"
          disabled={resumes.loading || running || (wide && confirmed)}
          onClick={onConfirm}
        >
          {confirmLabel(wide, confirmed, Boolean(selected))}
        </Button>
      )}
    </>
  );
}

function StepSheet({
  resumes,
  currentId,
}: {
  readonly resumes: HhResumesState;
  readonly currentId: string | null;
}) {
  return (
    <HhResumeSheet
      picker={resumes.picker}
      currentId={currentId}
      saving={resumes.saving}
      onClose={resumes.closePicker}
      onSignIn={resumes.signIn}
      onRetry={resumes.openPicker}
      onChoose={(item) => resumes.choose(item)}
      // Уже на шаге «Резюме»: выбор закрывает лист, создание — главная кнопка шага.
      onCreate={(item) => resumes.choose(item)}
      copyId={resumes.snapshot?.copy?.copyId}
    />
  );
}

type HhEditMode = 'copy' | 'current';

const EDIT_MODES = [
  { value: 'copy', label: 'Копия под вакансию' },
  { value: 'current', label: 'Правки в текущее' },
] as const;

function EditModeChoice({
  mode,
  disabled,
  onChange,
}: {
  readonly mode: HhEditMode;
  readonly disabled: boolean;
  readonly onChange: (mode: HhEditMode) => void;
}) {
  const name = useId();
  return (
    <SegControl
      label="Куда внести правки"
      name={name}
      value={mode}
      options={EDIT_MODES}
      onChange={(next) => {
        if (!disabled) onChange(next);
      }}
    />
  );
}

function MainResumeCheck({
  mode,
  disabled,
  onChange,
}: {
  readonly mode: HhEditMode;
  readonly disabled: boolean;
  readonly onChange: (mode: HhEditMode) => void;
}) {
  return (
    <label className="ap-check">
      <input
        type="checkbox"
        checked={mode === 'current'}
        disabled={disabled}
        onChange={(event) => onChange(event.currentTarget.checked ? 'current' : 'copy')}
      />
      Изменить основное резюме вместо нового
    </label>
  );
}

/** B787: незавершённая копия (id не подтверждён или ещё не готова, в т.ч. перепривязанная
 * с другой вакансии) — «за» исходным резюме: продолжить, а не начать заново. */
function ownCopyOf(snapshot: HhResumesState['snapshot'], selectedId: string | null) {
  const copy = snapshot?.copy;
  if (!copy) return null;
  const unfinished = !copy.copyId || copy.stage !== 'ready';
  return copy.copyId === selectedId || (unfinished && copy.sourceId === selectedId) ? copy : null;
}

/** Прочитанное резюме hh.ru листом (v2). */
function useHhPeek(selected: NonNullable<HhResumesState['snapshot']>['selected'] | undefined) {
  return useResumePeek(
    selected && hhSectionsRead(selected.sections) ? (
      <ResumeContent sections={selected.sections} />
    ) : null,
  );
}

/** Шаг «Резюме» отклика на hh.ru: отклик уходит резюме hh.ru, своё резюме не готовится. */
export function HhResumeStep(props: HhResumeStepProps) {
  const view = useContext(WideApplyView);
  const step = (
    <WithHhResumes vacancyId={props.vacancyId}>
      {(resumes) => <HhResume {...props} resumes={resumes} />}
    </WithHhResumes>
  );
  if (view !== null) return step;
  // 390 (v2 g06): лист резюме собран как карточка v2 — «На основе резюме», превью, «Одобрить».
  return (
    <WideApplyView.Provider value="hh">
      <div className="ap-hh-sheet">{step}</div>
    </WideApplyView.Provider>
  );
}

function HhResume({
  vacancyId,
  vacancyTitle,
  confirmed,
  onConfirm,
  dock,
  resumes,
}: HhResumeStepProps & { readonly resumes: HhResumesState }) {
  const { snapshot } = resumes;
  const edits = useHhResumeEdits(vacancyId, snapshot);
  const missing = useHhMissing(vacancyId, snapshot);
  const copy = useHhHiddenCopy(vacancyId, vacancyTitle, snapshot, resumes.replace);
  const selectedId = snapshot?.selected?.id ?? null;
  const ownCopy = ownCopyOf(snapshot, selectedId);
  // Править нечем — новое резюме повторило бы прежнее. Правки есть — по умолчанию в копию
  // под вакансию: исходное резюме на hh.ru видят все работодатели, его не трогаем.
  const choice = isTauriEnvironment() && !ownCopy && edits.edits.length > 0;
  // B787: кандидат выбирает — скрытая копия под вакансию или правки в текущее резюме.
  const [mode, setMode] = useState<HhEditMode>('copy');
  const offer = choice && mode === 'copy';
  const unfinished = ownCopy !== null && ownCopy.stage !== 'ready';
  const action = <StepActions {...{ resumes, copy, offer, unfinished, confirmed, onConfirm }} />;
  const wide = useContext(WideApplyView) !== null;
  const peek = useHhPeek(snapshot?.selected);
  const modes = { mode, disabled: copy.state.kind === 'running', onChange: setMode };
  return (
    <section className="lead cv-lead" aria-labelledby="rs-title">
      {choice && !wide ? <EditModeChoice {...modes} /> : null}
      <ResumeBody
        resumes={resumes}
        edits={edits}
        copy={copy}
        missing={missing}
        copyReady={ownCopy?.stage === 'ready'}
        canWrite={isTauriEnvironment() && !offer && !ownCopy}
        sheet={peek.sheet}
      />
      {dock ? (
        createPortal(action, dock)
      ) : (
        <div className="actions">
          {action}
          {peek.button}
        </div>
      )}
      {choice && wide ? <MainResumeCheck {...modes} /> : null}
      {peek.dialog}
      <StepSheet resumes={resumes} currentId={selectedId} />
    </section>
  );
}
