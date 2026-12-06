import { useId, useState } from 'react';
import { searchGeoPlaces } from '../../../../shared/geo/geoDirectory';
import type { SearchConditionsDraft } from '../../career-map/careerScreenTypes';
import { useGeoDirectory } from '../../geo/useGeoDirectory';
import { Icon, Link, StatusLine } from '../kit';
import { buildNodePath } from '../routes';
import { formatSalaryInput, parseSalary } from './conditionsModel';
import { useToggleList, type ToggleList } from './ToggleChecks';

const FORMATS = [
  ['office', 'В офисе'],
  ['hybrid', 'Гибрид'],
  ['remote', 'Удалённо'],
] as const;
const SHOWN = 6;

function Chips({ list, label }: { readonly list: ToggleList; readonly label: string }) {
  return (
    <div className="chips" role="group" aria-label={label}>
      {list.items.map((item) => (
        <button
          className="chip"
          type="button"
          key={item}
          aria-pressed={list.isOn(item)}
          onClick={() => list.toggle(item)}
        >
          {list.isOn(item) ? <Icon name="check" /> : null}
          {item}
        </button>
      ))}
    </div>
  );
}

function AddField(props: {
  readonly label: string;
  readonly placeholder: string;
  readonly options?: readonly string[];
  readonly onQuery?: (value: string) => void;
  readonly onAdd: (value: string) => void;
}) {
  const id = useId();
  const [text, setText] = useState('');
  const add = (value: string) => {
    if (!value.trim()) return;
    props.onAdd(value.trim());
    setText('');
    props.onQuery?.('');
  };
  return (
    <div className="field">
      <label htmlFor={id}>{props.label}</label>
      <input
        id={id}
        type="text"
        value={text}
        placeholder={props.placeholder}
        autoComplete="off"
        onChange={(event) => {
          setText(event.target.value);
          props.onQuery?.(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            add(text);
          }
        }}
      />
      {props.options && props.options.length > 0 ? (
        <div className="chips" role="group" aria-label="Найденные места">
          {props.options.map((place) => (
            <button className="chip is-add" type="button" key={place} onClick={() => add(place)}>
              <Icon name="plus" />
              {place}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function SalaryField(props: {
  readonly salary: string;
  readonly error: string | null;
  readonly withoutSalary: boolean;
  readonly onSalary: (value: string) => void;
  readonly onWithout: (value: boolean) => void;
}) {
  const salaryId = useId();
  return (
    <div className="field">
      <label htmlFor={salaryId}>Деньги от, ₽ в месяц на руки</label>
      <input
        id={salaryId}
        type="text"
        inputMode="numeric"
        value={props.salary}
        placeholder="Не указано"
        aria-invalid={props.error ? true : undefined}
        onChange={(event) => props.onSalary(event.target.value)}
      />
      {props.error ? (
        <small className="is-err">
          <Icon name="warn" />
          {props.error}
        </small>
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
    <fieldset className="field">
      <legend>Формат</legend>
      <div className="chips" role="group" aria-label="Формат">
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

function PlacesField({ places }: { readonly places: ToggleList }) {
  const directory = useGeoDirectory();
  const [query, setQuery] = useState('');
  const options =
    query.trim() && directory.ready
      ? searchGeoPlaces(query.trim(), SHOWN)
          .map((place) => place.value)
          .filter((place) => !places.items.includes(place))
      : [];
  return (
    <fieldset className="field">
      <legend>Где работать</legend>
      <Chips list={places} label="Места" />
      {directory.failed ? (
        <StatusLine state="err" text="Справочник мест не загрузился. Обновите страницу." />
      ) : null}
      <AddField
        label="Город, страна или удалённо"
        placeholder="Например, Казань"
        options={options}
        onQuery={setQuery}
        onAdd={places.add}
      />
    </fieldset>
  );
}

function StopField({ stop }: { readonly stop: ToggleList }) {
  return (
    <fieldset className="field">
      <legend>Стоп-лист</legend>
      <Chips list={stop} label="Компании" />
      <AddField label="Компания" placeholder="Например, Ладога Банк" onAdd={stop.add} />
    </fieldset>
  );
}

interface FormProps {
  readonly value: SearchConditionsDraft;
  readonly busy: boolean;
  readonly failed: boolean;
  readonly onSave: (next: SearchConditionsDraft) => void;
}

/** Черновик формы: места, деньги, формат, стоп-лист; `submit` проверяет сумму и отдаёт итог. */
function useConditionsDraft({ value, onSave }: FormProps) {
  const places = useToggleList(value.geography.selected);
  const stop = useToggleList(value.stopList.map((company) => company.name));
  const [salary, setSalary] = useState(formatSalaryInput(value.salaryFrom.amountRubles));
  const [withoutSalary, setWithoutSalary] = useState(value.salaryFrom.showWithoutSalary);
  const [format, setFormat] = useState(value.format);
  const [error, setError] = useState<string | null>(null);
  const submit = () => {
    const parsed = parseSalary(salary);
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }
    setError(null);
    const kept = new Map(value.stopList.map((company) => [company.name, company]));
    onSave({
      geography: { ...value.geography, selected: places.checked },
      salaryFrom: { amountRubles: parsed.value, showWithoutSalary: withoutSalary },
      format,
      stopList: stop.checked.map(
        (name) => kept.get(name) ?? { id: name, name, origin: 'manual' as const },
      ),
    });
  };
  return {
    places,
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

/** c10 на 390 (макет career-conditions#usloviya): все условия одной формой и «Сохранить условия» над таб-баром. */
export function ConditionsForm(props: FormProps) {
  const draft = useConditionsDraft(props);
  return (
    <div className="cr-mob cr-m-view cc-m">
      <form
        className="card cr-card cc-form"
        aria-labelledby="ccf-title"
        onSubmit={(event) => {
          event.preventDefault();
          draft.submit();
        }}
      >
        <div className="cr-sec-h">
          <h2 id="ccf-title">Условия поиска</h2>
        </div>
        <p className="cr-s">
          Увидите только вакансии, которые подходят вам по деньгам, городу и формату.
        </p>
        <PlacesField places={draft.places} />
        <SalaryField
          salary={draft.salary}
          error={draft.error}
          withoutSalary={draft.withoutSalary}
          onSalary={draft.setSalary}
          onWithout={draft.setWithoutSalary}
        />
        <FormatField format={draft.format} onChange={draft.setFormat} />
        <StopField stop={draft.stop} />
        <button
          className="btn is-primary is-lg cr-pin"
          type="submit"
          disabled={props.busy}
          aria-busy={props.busy || undefined}
        >
          Сохранить условия
        </button>
        <Link className="btn is-quiet cr-m-link" to={buildNodePath('s09')}>
          Отменить
        </Link>
      </form>
      {props.failed ? (
        <StatusLine
          state="err"
          text="Не сохранилось. Значение осталось в поле — попробуйте ещё раз."
        />
      ) : null}
    </div>
  );
}
