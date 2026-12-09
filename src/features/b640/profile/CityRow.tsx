import { useState, type FormEvent } from 'react';
import { saveResumeStudioDraft } from '../../resume/resumeApi';
import type { ResumeDraft } from '../../resume/resumeTypes';
import { Button, Icon } from '../kit';
import { livesIn } from './desktopModel';
import { freshDraft, PROFILE_CHANGED } from './ExperienceEditScreen';
import { RESIDENCE_MAX, residenceCity, withResidence } from './residenceModel';

async function saveCity(city: string): Promise<void> {
  await saveResumeStudioDraft(withResidence(await freshDraft(), city, new Date()));
  window.dispatchEvent(new Event(PROFILE_CHANGED));
}

interface EditorProps {
  readonly initial: string;
  readonly onClose: () => void;
}

interface FieldProps {
  readonly city: string;
  readonly busy: boolean;
  readonly failed: boolean;
  readonly onCity: (city: string) => void;
}

function CityField({ city, busy, failed, onCity }: FieldProps) {
  return (
    <div className="field">
      <label htmlFor="city-input">Город</label>
      <input
        id="city-input"
        type="text"
        autoComplete="address-level2"
        maxLength={RESIDENCE_MAX}
        value={city}
        disabled={busy}
        aria-invalid={failed || undefined}
        aria-describedby={failed ? 'city-input-e' : undefined}
        onChange={(event) => onCity(event.target.value)}
      />
      {failed ? (
        <small className="is-err" id="city-input-e" role="alert">
          <Icon name="warn" />
          Город не сохранился
        </small>
      ) : null}
    </div>
  );
}

/** s01h: поле «Город», «Сохранить» и «Отменить» на месте строки. */
function CityEditor({ initial, onClose }: EditorProps) {
  const [city, setCity] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !city.trim()) return;
    setBusy(true);
    setFailed(false);
    try {
      await saveCity(city);
      onClose();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="phead-cedit"
      aria-label="Город"
      noValidate
      onSubmit={(event) => void submit(event)}
    >
      <CityField city={city} busy={busy} failed={failed} onCity={setCity} />
      <div className="cc-acts">
        <Button type="submit" variant="primary" icon="check" disabled={busy || !city.trim()}>
          Сохранить
        </Button>
        <button type="button" className="row-act is-neutral" onClick={onClose}>
          Отменить
        </button>
      </div>
    </form>
  );
}

/** s01g: «Живу в Москве» и «Изменить» под должностью; без города — вопрос и «Указать город». */
export function CityRow({
  draft,
  compact = false,
}: {
  readonly draft: ResumeDraft;
  /** 390 (макет G8): одна кнопка «булавка · город» под должностью. */
  readonly compact?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const city = residenceCity(draft);
  if (editing) return <CityEditor initial={city ?? ''} onClose={() => setEditing(false)} />;
  if (compact) {
    return (
      <button
        type="button"
        className="pf-m-city"
        aria-label={city ? 'Изменить город' : undefined}
        onClick={() => setEditing(true)}
      >
        <Icon name="pin" />
        {city ? livesIn(city) : 'Указать город'}
      </button>
    );
  }
  return (
    <p className={city ? 'phead-city' : 'phead-city is-ask'}>
      <span>{city ? livesIn(city) : 'Где вы ищете работу?'}</span>
      <button
        type="button"
        className="row-act"
        aria-label={city ? 'Изменить город' : undefined}
        onClick={() => setEditing(true)}
      >
        {city ? 'Изменить' : 'Указать город'}
      </button>
    </p>
  );
}
