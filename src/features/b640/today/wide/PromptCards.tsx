import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { getRoleHypotheses } from '../../../coach/coachApi';
import { apiErrorMessage } from '../../../coach/apiClient';
import { getResumeStudio } from '../../../resume/resumeApi';
import { pluralRu } from '../../../../../shared/pluralRu';
import { addOwnRole, loadSelectionTotal } from '../../career/careerApi';
import { Button, StatusLine, useIsMobile } from '../../kit';
import { changeStatus } from '../../profile/statusChoice';
import { buildNodePath } from '../../routes';
import { useShell } from '../../shell/ShellContext';
import { useLoad } from '../useLoad';
import { Go } from './cards';
import { experienceTags, type PromptKind } from './wideModel';

/** Макеты w1–w4: вопрос статуса, пока кандидат на него не ответил. */

interface PromptProps {
  readonly onSkip: () => void;
  /** Ответ сохранён: экран перечитывает день. */
  readonly onDone: () => void;
}

function Shell({
  title,
  text,
  children,
}: {
  readonly title: string;
  readonly text: string;
  readonly children: ReactNode;
}) {
  return (
    <section className="td-card td-next" aria-labelledby="td-next-t">
      <h2 id="td-next-t">{title}</h2>
      <p>{text}</p>
      {children}
    </section>
  );
}

function Skip({ onSkip }: { readonly onSkip: () => void }) {
  return (
    <Button variant="quiet" onClick={onSkip}>
      Пропустить
    </Button>
  );
}

function useSave(save: (value: string) => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = (value: string) => async (event: FormEvent) => {
    event.preventDefault();
    const text = value.trim();
    if (!text || busy) return;
    setBusy(true);
    setError(null);
    try {
      await save(text);
    } catch (reason) {
      setError(apiErrorMessage(reason, 'Не сохранилось. Попробуйте ещё раз.'));
      setBusy(false);
    }
  };
  return { busy, error, submit };
}

interface FieldFormProps {
  readonly id: string;
  readonly label: string;
  readonly placeholder?: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly submitLabel: string;
  readonly save: ReturnType<typeof useSave>;
  readonly children: ReactNode;
}

function FieldForm(props: FieldFormProps) {
  return (
    <form className="td-form" onSubmit={(event) => void props.save.submit(props.value)(event)}>
      <div className="td-field">
        <label htmlFor={props.id}>{props.label}</label>
        <input
          id={props.id}
          maxLength={200}
          placeholder={props.placeholder}
          value={props.value}
          onChange={(event) => props.onChange(event.currentTarget.value)}
        />
      </div>
      {props.save.error ? <StatusLine state="err" text={props.save.error} /> : null}
      <div className="td-acts td-form-acts">
        <button
          className="btn is-primary is-lg"
          type="submit"
          disabled={!props.value.trim() || props.save.busy}
          aria-busy={props.save.busy || undefined}
        >
          {props.submitLabel}
        </button>
        {props.children}
      </div>
    </form>
  );
}

const COUNT_DELAY_MS = 400;

/** Число вакансий по названной роли; не прочиталось — кнопка без числа. */
function useRoleTotal(role: string): number | null {
  const [total, setTotal] = useState<number | null>(null);
  useEffect(() => {
    setTotal(null);
    const title = role.trim();
    if (title.length < 2) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      loadSelectionTotal([title], controller.signal).then(
        (count) => setTotal(count),
        () => undefined,
      );
    }, COUNT_DELAY_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [role]);
  return total;
}

function showLabel(total: number | null): string {
  return total
    ? `Показать ${pluralRu(total, ['вакансию', 'вакансии', 'вакансий'])}`
    : 'Показать вакансии';
}

function RolePrompt({ onSkip, onDone }: PromptProps) {
  const { navigate } = useShell();
  const [role, setRole] = useState('');
  const total = useRoleTotal(role);
  const save = useSave(async (title) => {
    await addOwnRole(title);
    onDone();
    navigate(buildNodePath('s07'));
  });
  return (
    <Shell title="Какую роль ищете?" text="Покажем вакансии по ней и зарплату в вашем городе.">
      <FieldForm
        id="td-role"
        label="Роль"
        value={role}
        onChange={setRole}
        submitLabel={showLabel(total)}
        save={save}
      >
        <Go to={buildNodePath('s10')} label="Помочь выбрать" />
        <Skip onSkip={onSkip} />
      </FieldForm>
    </Shell>
  );
}

const readDraft = () => getResumeStudio().then((view) => view.draft);

function RolesPrompt({ onSkip }: PromptProps) {
  const roles = useLoad(getRoleHypotheses);
  const draft = useLoad(readDraft);
  const count = roles.state === 'ready' ? roles.data.length : 0;
  const tags = draft.state === 'ready' ? experienceTags(draft.data, new Date()) : [];
  const mobile = useIsMobile();
  const found = pluralRu(count, ['роль', 'роли', 'ролей']);
  const text = count
    ? mobile
      ? `Нашли ${found} по вашему опыту.`
      : `По вашему опыту нашли ${found} с зарплатой и числом вакансий.`
    : 'По вашему опыту подберём роли с зарплатой и числом вакансий.';
  return (
    <Shell title="Посмотрите, кем вы можете работать" text={text}>
      {tags.length > 0 ? (
        <ul className="td-tags">
          {tags.map((tag) => (
            <li key={tag}>{tag}</li>
          ))}
        </ul>
      ) : null}
      <div className="td-acts td-form-acts">
        <Go kind="primary" to={buildNodePath('s10')} label="Показать роли" />
        <Skip onSkip={onSkip} />
      </div>
    </Shell>
  );
}

function SwitchPrompt({ onSkip, onDone }: PromptProps) {
  const { navigate } = useShell();
  const [role, setRole] = useState('');
  const save = useSave(async (title) => {
    await changeStatus({ status: 'changing_profession', targetProfession: title }, {});
    onDone();
    navigate(buildNodePath('s11'));
  });
  return (
    <Shell
      title="Куда хотите перейти?"
      text="Покажем, что из опыта уже подходит и чего не хватает. Подберём вакансии в промежуточной роли."
    >
      <FieldForm
        id="td-new-role"
        label="Новая роль"
        placeholder="Например, продакт-менеджер"
        value={role}
        onChange={setRole}
        submitLabel="Выбрать новую роль"
        save={save}
      >
        <Go to={buildNodePath('s10')} label="Помочь выбрать" />
        <Skip onSkip={onSkip} />
      </FieldForm>
    </Shell>
  );
}

function GoalPrompt({ onSkip }: PromptProps) {
  const { navigate } = useShell();
  const [goal, setGoal] = useState('');
  // Цели нужны показатели и срок: форма «Новая цель» открывается с названием.
  const save = useSave(async (title) => {
    navigate(`${buildNodePath('d02b')}?title=${encodeURIComponent(title)}`);
  });
  return (
    <Shell
      title="Какую должность хотите через год?"
      text="Сравним с вашей ролью и соберём план на 90 дней в «Дневнике»."
    >
      <FieldForm
        id="td-goal"
        label="Цель"
        placeholder="Например, операционный директор"
        value={goal}
        onChange={setGoal}
        submitLabel="Поставить цель"
        save={save}
      >
        <Skip onSkip={onSkip} />
      </FieldForm>
    </Shell>
  );
}

const PROMPTS: Readonly<Record<PromptKind, (props: PromptProps) => ReactNode>> = {
  role: RolePrompt,
  roles: RolesPrompt,
  switch: SwitchPrompt,
  goal: GoalPrompt,
};

export function PromptCard({ kind, ...props }: PromptProps & { readonly kind: PromptKind }) {
  const Prompt = PROMPTS[kind];
  return <Prompt {...props} />;
}
