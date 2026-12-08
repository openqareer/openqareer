import { useEffect, useId, useRef, useState } from 'react';
import type { SearchConditionsDraft } from '../../career-map/careerScreenTypes';
import { Icon, Link } from '../kit';
import { buildNodePath } from '../routes';
import { useConditionFacets } from './conditionFacets';
import { formatSalaryInput, parseSalary, salaryHint } from './conditionsModel';
import { createWhere, isRemoteOn } from './conditionsPlaces';
import { ConditionsError, ConditionsToast } from './ConditionsStates';
import { ConditionsStop } from './ConditionsStop';
import { ConditionsWhere } from './ConditionsWhere';
import { useToggleList } from './ToggleChecks';

const FORMATS = [
  ['office', 'В офисе'],
  ['hybrid', 'Гибрид'],
] as const;

function SalaryField(props: {
  readonly salary: string;
  readonly error: string | null;
  readonly withoutSalary: boolean;
  readonly onSalary: (value: string) => void;
  readonly onWithout: (value: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="cc-money">
      <label htmlFor={id}>Деньги от, ₽ в месяц на руки</label>
      <input
        id={id}
        className="cc-input"
        type="text"
        inputMode="numeric"
        value={props.salary}
        placeholder="Не указано"
        aria-invalid={props.error ? true : undefined}
        aria-describedby={props.error ? `${id}-err` : undefined}
        onChange={(event) => props.onSalary(event.target.value)}
      />
      {props.error ? (
        <p className="cc-ferr" id={`${id}-err`} role="alert">
          <Icon name="warn" />
          {props.error}
        </p>
      ) : null}
      <label className="cc-sw">
        <input
          type="checkbox"
          role="switch"
          checked={props.withoutSalary}
          onChange={(event) => props.onWithout(event.target.checked)}
        />
        Показывать вакансии без зарплаты
      </label>
    </div>
  );
}

type Format = SearchConditionsDraft['format'];

function FormatField(props: {
  readonly format: Format;
  readonly onChange: (next: Format) => void;
}) {
  const { format } = props;
  return (
    <fieldset className="cc-format">
      <legend>Формат</legend>
      <div className="chips">
        {FORMATS.map(([kind, label]) => (
          <button
            className="chip"
            type="button"
            key={kind}
            aria-pressed={format[kind]}
            onClick={() => props.onChange({ ...format, [kind]: !format[kind] })}
          >
            {format[kind] ? <Icon name="check" /> : null}
            {label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

interface FormProps {
  readonly value: SearchConditionsDraft;
  readonly busy: boolean;
  readonly failed: boolean;
  readonly saved: boolean;
  /** «Вернуть прежнее» не записалось: «Повторить» повторяет отмену. */
  readonly undoFailed?: boolean;
  readonly onSave: (next: SearchConditionsDraft) => void;
  readonly onUndo: () => void;
}

/** Черновик формы: места, деньги, формат, стоп-лист; `submit` проверяет сумму и отдаёт итог. */
function useConditionsDraft({ value, onSave }: FormProps) {
  const [where, setWhere] = useState(() =>
    createWhere(value.geography.selected, value.format.remote),
  );
  const stop = useToggleList(value.stopList.map((company) => company.name));
  const [salary, setSalary] = useState(formatSalaryInput(value.salaryFrom.amountRubles));
  const [withoutSalary, setWithoutSalary] = useState(value.salaryFrom.showWithoutSalary);
  const [format, setFormat] = useState(value.format);
  const [error, setError] = useState<string | null>(null);
  const submit = () => {
    const parsed = parseSalary(salary);
    if (!parsed.ok) {
      setError(salaryHint(parsed.error));
      return;
    }
    setError(null);
    const kept = new Map(value.stopList.map((company) => [company.name, company]));
    onSave({
      geography: { ...value.geography, selected: where.locations },
      salaryFrom: { amountRubles: parsed.value, showWithoutSalary: withoutSalary },
      format: { ...format, remote: isRemoteOn(where) },
      stopList: stop.checked.map(
        (name) => kept.get(name) ?? { id: name, name, origin: 'manual' as const },
      ),
    });
  };
  return {
    where,
    setWhere,
    stop,
    salary,
    setSalary,
    withoutSalary,
    setWithoutSalary,
    format,
    setFormat,
    error,
    submit,
  };
}

/** Подборка читалась по условиям, с которыми открыли форму. */
function useReadConditions(value: SearchConditionsDraft) {
  const [read] = useState(() => ({
    locations: value.geography.selected,
    remote: value.format.remote,
  }));
  return read;
}

function SaveError({ onRetry }: { readonly onRetry: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  // Кнопка сохранения закреплена: сбой не должен остаться за краем экрана.
  useEffect(() => box.current?.scrollIntoView?.({ block: 'center' }), []);
  return (
    <div ref={box}>
      <ConditionsError text="Не сохранилось." onRetry={onRetry} />
    </div>
  );
}

function Failure(props: FormProps & { readonly onResubmit: () => void }) {
  if (!props.failed && !props.undoFailed) return null;
  return <SaveError onRetry={props.undoFailed ? props.onUndo : props.onResubmit} />;
}

/** c10 на 390 (макет career-conditions#usloviya): все условия одной формой и «Сохранить условия» над таб-баром. */
export function ConditionsForm(props: FormProps) {
  const draft = useConditionsDraft(props);
  const facets = useConditionFacets();
  const read = useReadConditions(props.value);
  return (
    <div className="cr-mob cc-m">
      <form
        aria-labelledby="ccf-title"
        onSubmit={(event) => {
          event.preventDefault();
          draft.submit();
        }}
      >
        <div className="cc-form">
          <h2 className="cc-title" id="ccf-title">
            Условия поиска
          </h2>
          <ConditionsWhere
            where={draft.where}
            facets={facets}
            saved={read}
            onChange={draft.setWhere}
          />
          <SalaryField
            salary={draft.salary}
            error={draft.error}
            withoutSalary={draft.withoutSalary}
            onSalary={draft.setSalary}
            onWithout={draft.setWithoutSalary}
          />
          <FormatField format={draft.format} onChange={draft.setFormat} />
          <Link className="btn is-quiet cc-cancel" to={buildNodePath('s09')}>
            Отменить
          </Link>
        </div>
        <ConditionsStop stop={draft.stop} />
        <Failure {...props} onResubmit={draft.submit} />
        <button
          className="btn is-primary cc-save"
          type="submit"
          disabled={props.busy}
          aria-busy={props.busy || undefined}
        >
          Сохранить условия
        </button>
      </form>
      {props.saved ? <ConditionsToast onUndo={props.onUndo} /> : null}
    </div>
  );
}
