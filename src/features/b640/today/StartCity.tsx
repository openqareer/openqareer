import { useState, type FormEvent } from 'react';
import { apiErrorMessage } from '../../coach/apiClient';
import type { SearchConditionsDraft } from '../../career-map/careerScreenTypes';
import { loadConditions, saveConditions, type ConditionsData } from '../career/conditionsApi';
import { Button, Icon, StatusLine } from '../kit';
import { CITY_CHOICES, hasCity, toggleCity, toggleRemote } from './startCityModel';
import { useLoad } from './useLoad';

/** Выбор сохраняется сразу в условия поиска; пока пишем, кнопки не нажимаются. */
function useCityAnswer() {
  const read = useLoad(loadConditions);
  const [saved, setSaved] = useState<ConditionsData | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const data = saved ?? (read.state === 'ready' ? read.data : null);
  async function save(next: SearchConditionsDraft) {
    if (!data || busy) return;
    setBusy(true);
    setError(null);
    try {
      setSaved(await saveConditions(data, next));
    } catch (reason) {
      setError(apiErrorMessage(reason, 'Не сохранилось. Нажмите ещё раз.'));
    } finally {
      setBusy(false);
    }
  }
  return { read, data, busy, error, save };
}

function Chip({
  label,
  pressed,
  disabled,
  onClick,
}: {
  readonly label: string;
  readonly pressed: boolean;
  readonly disabled: boolean;
  readonly onClick: () => void;
}) {
  return (
    <button
      className="st-chip"
      type="button"
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
    >
      {label}
    </button>
  );
}

/** Поле открыли нажатием на «Другой город»: фокус переходит в него. */
const focusOnOpen = (input: HTMLInputElement | null) => input?.focus();

function OtherCity({
  disabled,
  onAdd,
}: {
  /** Пока условия не прочитаны или пишутся, набранное не принимается и не теряется. */
  readonly disabled: boolean;
  readonly onAdd: (city: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [city, setCity] = useState('');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (disabled) return;
    onAdd(city);
    setCity('');
    setOpen(false);
  };
  if (!open) {
    return (
      <button className="st-chip" type="button" disabled={disabled} onClick={() => setOpen(true)}>
        <Icon name="plus" />
        Другой город
      </button>
    );
  }
  return (
    <form className="st-city-form" onSubmit={submit}>
      <input
        ref={focusOnOpen}
        aria-label="Другой город"
        maxLength={80}
        value={city}
        onChange={(event) => setCity(event.currentTarget.value)}
      />
      <Button type="submit" disabled={disabled || !city.trim()}>
        Добавить
      </Button>
    </form>
  );
}

function Chips({ answer }: { readonly answer: ReturnType<typeof useCityAnswer> }) {
  const { data, busy, save } = answer;
  const conditions = data?.conditions ?? null;
  const off = !conditions || busy;
  const known: readonly string[] = CITY_CHOICES;
  const own = (conditions?.geography.selected ?? []).filter((city) => !known.includes(city));
  return (
    <div className="st-chips" role="group" aria-labelledby="st-city-q">
      {[...CITY_CHOICES, ...own].map((city) => (
        <Chip
          key={city}
          label={city}
          disabled={off}
          pressed={conditions ? hasCity(conditions, city) : false}
          onClick={() => conditions && void save(toggleCity(conditions, city))}
        />
      ))}
      <Chip
        label="Удалённо"
        disabled={off}
        pressed={conditions?.format.remote ?? false}
        onClick={() => conditions && void save(toggleRemote(conditions))}
      />
      <OtherCity
        disabled={off}
        onAdd={(city) =>
          conditions && !hasCity(conditions, city) && void save(toggleCity(conditions, city))
        }
      />
    </div>
  );
}

/** Макет o03: в резюме нет города — спрашиваем, пока идёт разбор. */
export function CityQuestion() {
  const answer = useCityAnswer();
  return (
    <div className="st-ask">
      <h3 id="st-city-q">Где вы ищете работу?</h3>
      <p>В резюме город не указан.</p>
      <Chips answer={answer} />
      {answer.read.state === 'error' ? (
        <StatusLine
          state="err"
          text="Условия поиска не загрузились."
          action={
            <Button size="sm" icon="repeat" onClick={answer.read.retry}>
              Повторить
            </Button>
          }
        />
      ) : null}
      {answer.error ? <StatusLine state="err" text={answer.error} /> : null}
    </div>
  );
}
