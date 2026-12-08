import { useContext, useId, useState, type ReactNode } from 'react';
import type { LetterScreenState } from '../../vacancies/vacancyLetterController';
import { Button, Icon, StatusLine, useIsMobile } from '../kit';
import { LetterApproved } from './LetterApproved';
import type { ApplyApprovalState } from './usePreviousLetter';
import type { LetterVariantsState } from './useLetterVariants';
import { VariantButton, VariantSwitch } from './VariantControls';
import { InlineApply, WideApplyView } from './inlineApply';
import { InlineLetterActions, InlineLetterHead } from './InlineLetter';
import {
  COLD_RECIPIENT,
  recipientOptions,
  type ApplyHead,
  type RecipientOption,
} from './model/applyModel';
import type { ReferralKind } from './model/referralModel';
import { ReferralChain, ReferralLetter, SentMessages, useSentHistory } from './ReferralLetter';
import { useStateCopy } from './wide/useStateCopy';

const TONES = [
  { value: 'executive', label: 'Деловой' },
  { value: 'confident', label: 'Тёплый' },
  { value: 'technical', label: 'Технический' },
] as const;
const LANGUAGES = [
  { value: 'auto', label: 'Определить по вакансии' },
  { value: 'ru', label: 'Русский' },
  { value: 'en', label: 'English' },
] as const;
const LANGUAGE_NAMES = { ru: 'русский', en: 'English' } as const;
/** g06s: короткие значения, чтобы тон и язык встали одной строкой. */
const SHORT_LANGUAGES = [
  { value: 'auto', label: 'по вакансии' },
  { value: 'ru', label: 'русский' },
  { value: 'en', label: 'английский' },
] as const;

/** Письмо одобрено или ждёт пересборки по новым фактам: его настройки и текст не меняются. */
function isLocked(letter: LetterScreenState): boolean {
  return Boolean(letter.approval.saved) || letter.approval.stale === true;
}

interface RecipientProps {
  readonly letter: LetterScreenState;
  readonly options: readonly RecipientOption[];
  readonly selected: RecipientOption | undefined;
  readonly onPick: (option: RecipientOption) => void;
  /** Цепочка знакомств под выбором (o02g). */
  readonly children?: ReactNode;
}

function RecipientSeg({
  name,
  options,
  value,
  disabled,
  onPick,
}: {
  readonly name: string;
  readonly options: readonly RecipientOption[];
  readonly value: string;
  readonly disabled: boolean;
  readonly onPick: (option: RecipientOption) => void;
}) {
  return (
    <div className="ap-seg" role="radiogroup" aria-label="Кому">
      {options.map((option) => (
        <label key={option.value}>
          <input
            type="radio"
            name={name}
            checked={option.value === value}
            disabled={disabled}
            onChange={() => onPick(option)}
          />
          <span>{option.label}</span>
        </label>
      ))}
    </div>
  );
}

/** «Кому»: работодателю напрямую или через знакомого. Строка видна и при одном адресате (B645). */
function Recipient({ letter, options, selected, onPick, children }: RecipientProps) {
  const id = useId();
  // g06s: единственный адресат строкой «Кому» не показывается.
  const inline = useContext(InlineApply);
  const wide = useContext(WideApplyView);
  if (options.length === 0 || (inline && options.length === 1)) return null;
  // v2: два-три адресата видны сразу переключателем.
  if (wide && options.length <= 3) {
    return (
      <>
        <RecipientSeg
          name={id}
          options={options}
          value={selected?.value ?? COLD_RECIPIENT}
          disabled={isLocked(letter)}
          onPick={onPick}
        />
        {children}
      </>
    );
  }
  return (
    <div className="lt-to">
      <label className="lt-to-l" htmlFor={id}>
        Кому
      </label>
      <select
        id={id}
        value={selected?.value ?? COLD_RECIPIENT}
        disabled={isLocked(letter)}
        onChange={(event) => {
          const picked = options.find((option) => option.value === event.currentTarget.value);
          if (picked) onPick(picked);
        }}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      {children}
    </div>
  );
}

/** Выбранный адресат: путь из контроллера и вид просьбы знакомому. */
function selectedOption(
  options: readonly RecipientOption[],
  letter: LetterScreenState,
  kind: ReferralKind | null,
): RecipientOption | undefined {
  const pathId = letter.circle.selectedPathId;
  if (!pathId) return options.find((option) => option.value === COLD_RECIPIENT);
  const ofPath = options.filter((option) => option.pathId === pathId);
  return ofPath.find((option) => option.referral?.kind === kind) ?? ofPath[0];
}

interface SelectFieldProps {
  readonly id: string;
  readonly label: string;
  readonly value: string;
  readonly options: readonly { readonly value: string; readonly label: string }[];
  readonly disabled: boolean;
  readonly onChange: (value: string) => void;
  /** g06s: значения в строке «Тон деловой» пишутся со строчной. */
  readonly lowercase?: boolean;
}

function SelectField(props: SelectFieldProps) {
  const { id, label, value, options, disabled, onChange, lowercase } = props;
  return (
    <div className="ls-f">
      <label className="ls-l" htmlFor={id}>
        {label}
      </label>
      <select
        id={id}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.currentTarget.value)}
      >
        {options.map((item) => (
          <option key={item.value} value={item.value}>
            {lowercase ? item.label.toLowerCase() : item.label}
          </option>
        ))}
      </select>
    </div>
  );
}

function ToneAndLanguage({ letter }: { readonly letter: LetterScreenState }) {
  const id = useId();
  const tone = TONES.find((item) => item.value === letter.tone)?.label ?? TONES[0].label;
  const used = letter.draft.pitch?.language;
  const language = letter.language === 'auto' ? used : letter.language;
  // Одобренное письмо не пересобирается: сначала «Изменить письмо».
  const locked = isLocked(letter);
  const inline = useContext(InlineApply);
  const fields = (
    <>
      <SelectField
        id={`${id}-tone`}
        label="Тон"
        value={letter.tone}
        options={TONES}
        disabled={locked}
        lowercase={inline}
        onChange={(value) => letter.setTone(value as typeof letter.tone)}
      />
      <SelectField
        id={`${id}-lang`}
        label="Язык"
        value={letter.language}
        options={inline ? SHORT_LANGUAGES : LANGUAGES}
        disabled={locked}
        onChange={(value) => letter.setLanguage(value as typeof letter.language)}
      />
    </>
  );
  if (inline) return <div className="ap-lopts">{fields}</div>;
  return (
    <details className="ls ls-chip">
      <summary className="ls-sum">
        <span>{language ? `${tone} · ${LANGUAGE_NAMES[language]}` : tone}</span>
        <Icon name="down" />
      </summary>
      <div className="ls-body">{fields}</div>
    </details>
  );
}

interface ApprovalProps {
  readonly letter: LetterScreenState;
  readonly variants: LetterVariantsState;
  readonly onSend: () => void;
}

/** Не собрался снимок резюме: письмо не одобряется, пока резюме не готово. */
function ResumeGate({ letter }: { readonly letter: LetterScreenState }) {
  const failure = letter.approval.resumeFailure;
  const mobile = useStateCopy();
  if (!failure) return null;
  return (
    <StatusLine
      state="err"
      text={mobile ? 'Резюме под эту вакансию не собралось.' : 'Резюме под эту вакансию не собралось'}
      action={
        <>
          {failure.retried ? null : (
            <Button size="sm" onClick={() => void letter.approval.prepareResume()}>
              Повторить
            </Button>
          )}
          {failure.generalResume ? (
            <Button size="sm" onClick={() => void letter.approval.attachGeneralResume()}>
              Приложить общее резюме
            </Button>
          ) : null}
        </>
      }
    />
  );
}

/** Факты профиля опровергли число письма: дальше только пересборка и новое одобрение. */
function StaleFacts({ letter }: { readonly letter: LetterScreenState }) {
  const mobile = useStateCopy();
  return (
    <>
      <StatusLine state="err" text="Факты профиля изменились" className="ap-stale" />
      <div className="actions m-commit ap-state">
        <Button variant="primary" icon={mobile ? 'refresh' : 'repeat'} onClick={letter.approval.rebuild}>
          Пересобрать письмо
        </Button>
      </div>
    </>
  );
}

function DraftSaveFailure({ letter }: { readonly letter: LetterScreenState }) {
  const { retryDraftSave } = letter.approval;
  if (!retryDraftSave) return null;
  return (
    <StatusLine
      state="err"
      text="Правка не сохранилась"
      action={
        <Button size="sm" onClick={retryDraftSave}>
          Повторить
        </Button>
      }
    />
  );
}

function InlineApproval({ letter, variants }: Omit<ApprovalProps, 'onSend'>) {
  const { approval } = letter;
  return (
    <>
      {approval.saved ? (
        <LetterApproved previous={(approval as ApplyApprovalState).previous} />
      ) : (
        <ResumeGate letter={letter} />
      )}
      {approval.saved ? null : <DraftSaveFailure letter={letter} />}
      {approval.error ? <StatusLine state="err" text={approval.error} /> : null}
      <InlineLetterActions letter={letter} variants={variants} />
    </>
  );
}

function Approval({ letter, variants, onSend }: ApprovalProps) {
  const { approval, draft } = letter;
  const inline = useContext(InlineApply);
  const restoring = (approval as ApplyApprovalState).previous?.busy === true;
  if (approval.stale) return <StaleFacts letter={letter} />;
  if (inline) return <InlineApproval letter={letter} variants={variants} />;
  if (approval.saved) {
    return (
      <>
        <LetterApproved previous={(approval as ApplyApprovalState).previous} />
        <div className="actions m-commit">
          <Button variant="primary" icon="send" disabled={restoring} onClick={onSend}>
            К отправке
          </Button>
          <Button icon="edit" disabled={restoring} onClick={approval.reset}>
            Изменить письмо
          </Button>
        </div>
      </>
    );
  }
  return (
    <>
      <ResumeGate letter={letter} />
      <DraftSaveFailure letter={letter} />
      {approval.error ? <StatusLine state="err" text={approval.error} /> : null}
      <div className="actions m-commit">
        <Button
          variant="primary"
          icon="check"
          busy={approval.busy || draft.loading}
          disabled={!draft.text.trim()}
          onClick={() => void approval.approve()}
        >
          Одобрить
        </Button>
        <VariantButton variants={variants} phoneWish />
        {approval.revert ? (
          <Button variant="quiet" icon="undo" onClick={approval.revert}>
            Вернуть прежний
          </Button>
        ) : null}
      </div>
    </>
  );
}

function DraftFailure({ letter }: { readonly letter: LetterScreenState }) {
  const { draft } = letter;
  const mobile = useStateCopy();
  return (
    <StatusLine
      state="err"
      text={mobile ? 'Письмо не собралось.' : 'Письмо не собралось'}
      action={
        <Button size="sm" variant="primary" icon="repeat" onClick={draft.retry}>
          Повторить
        </Button>
      }
    />
  );
}

export interface LetterStepProps {
  readonly letter: LetterScreenState;
  readonly variants: LetterVariantsState;
  readonly head: ApplyHead;
  readonly onSend: () => void;
}

interface ReferralStepProps {
  readonly letter: LetterScreenState;
  readonly options: readonly RecipientOption[];
  readonly selected: RecipientOption & {
    readonly referral: NonNullable<RecipientOption['referral']>;
  };
  readonly onPick: (option: RecipientOption) => void;
}

/** g06z: на 390 история открывается кнопкой «Сообщения»; отправленного нет — нет и кнопки. */
function useMessagesToggle(history: ReturnType<typeof useSentHistory>) {
  const mobile = useIsMobile();
  const [open, setOpen] = useState(false);
  const button =
    mobile && history.some((item) => item.sentAt) ? (
      <Button variant="quiet" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        Сообщения
      </Button>
    ) : null;
  return { button, shown: !mobile || open };
}

/** O2g: письмо знакомому — цепочка, черновик B698 и отправленные ему сообщения. */
function ReferralStep({ letter, options, selected, onPick }: ReferralStepProps) {
  const path = letter.circle.selectedPath;
  const vacancyId = letter.circles.data?.vacancyId ?? '';
  const [sent, setSent] = useState(0);
  const history = useSentHistory(selected.referral.contactId, sent);
  const cold = options.find((option) => option.value === COLD_RECIPIENT);
  const messages = useMessagesToggle(history);
  return (
    <>
      <section className="lead" aria-labelledby="lt-title">
        <h2 className="lead-title is-long" id="lt-title">
          Проверьте письмо
        </h2>
        <Recipient letter={letter} options={options} selected={selected} onPick={onPick}>
          {path ? <ReferralChain path={path} pick={selected.referral} /> : null}
        </Recipient>
        {path && vacancyId ? (
          <ReferralLetter
            vacancyId={vacancyId}
            path={path}
            pick={selected.referral}
            onSent={() => setSent((count) => count + 1)}
            more={messages.button}
            onClose={() => {
              if (cold) onPick(cold);
            }}
          />
        ) : null}
      </section>
      {messages.shown || !path || !vacancyId ? (
        <SentMessages items={history} name={selected.referral.via.fullName} />
      ) : null}
    </>
  );
}

interface EmployerLetterProps extends LetterStepProps {
  readonly recipient: ReactNode;
}

/** Письмо работодателю: тон и язык, текст и одобрение. */
function EmployerLetter({ letter, variants, onSend, recipient }: EmployerLetterProps) {
  const { draft, circles, approval } = letter;
  // B716: одобренное письмо — свой текст с сервера; пересборка черновика ему не нужна.
  const saved = isLocked(letter);
  // B724: после «Изменить письмо» в поле одобренный (или исправленный) текст — его не прячем,
  // пока черновик собирается или если он не собрался.
  const kept = !saved && draft.text.trim() !== '';
  const rebuilding = !saved && draft.loading && !approval.keepsText;
  const pending = !saved && !kept && (circles.loading || (draft.loading && !draft.pitch));
  const failed = !saved && Boolean(draft.error);
  const inline = useContext(InlineApply);
  return (
    <section className="lead" aria-labelledby="lt-title">
      {inline ? (
        <InlineLetterHead variants={variants} locked={saved} />
      ) : (
        <h2 className="lead-title is-long" id="lt-title">
          {approval.saved ? 'Письмо одобрено' : 'Проверьте письмо'}
        </h2>
      )}
      {recipient}
      <ToneAndLanguage letter={letter} />
      {pending ? (
        <p className="ls-state" role="status">
          Собираем письмо…
        </p>
      ) : null}
      {!pending && failed && !kept ? <DraftFailure letter={letter} /> : null}
      {!pending && (!failed || kept) ? (
        <>
          {saved || inline ? null : <VariantSwitch variants={variants} />}
          <textarea
            className="letter full ap-letter"
            aria-label="Текст письма"
            value={draft.text}
            readOnly={saved || rebuilding}
            onChange={(event) => draft.setText(event.currentTarget.value)}
          />
          {rebuilding ? (
            <p className="ls-state" role="status">
              Пересобираем письмо…
            </p>
          ) : failed ? (
            <DraftFailure letter={letter} />
          ) : (
            <Approval letter={letter} variants={variants} onSend={onSend} />
          )}
        </>
      ) : null}
    </section>
  );
}

/** Шаг «Письмо» (O2): адресат; работодателю — письмо, знакомому — просьба (O2g). */
export function LetterStep(props: LetterStepProps) {
  const { letter, head } = props;
  const options = recipientOptions(letter.circles.data?.circles ?? [], head.source);
  const [kind, setKind] = useState<ReferralKind | null>(null);
  const selected = selectedOption(options, letter, kind);
  const onPick = (option: RecipientOption) => {
    letter.circle.setCircle(option.circle);
    letter.circle.setSelectedPathId(option.pathId);
    setKind(option.referral?.kind ?? null);
  };
  if (selected?.referral) {
    return (
      <ReferralStep
        letter={letter}
        options={options}
        selected={{ ...selected, referral: selected.referral }}
        onPick={onPick}
      />
    );
  }
  return (
    <EmployerLetter
      {...props}
      recipient={
        <Recipient letter={letter} options={options} selected={selected} onPick={onPick} />
      }
    />
  );
}
