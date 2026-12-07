import { useState, type FormEvent } from 'react';
import { saveResumeStudioDraft } from '../../resume/resumeApi';
import type { ResumeDraft } from '../../resume/resumeTypes';
import { Icon } from '../kit';
import { cityIn } from './desktopModel';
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
      setBusy(false);
    }
  }

  return (
    <form className="mx-edit" aria-label="Город" noValidate onSubmit={(e) => void submit(e)}>
      <div className="field">
        <label htmlFor="mx-city">Город, где живёте</label>
        <input
          className="input"
          id="mx-city"
          autoComplete="address-level2"
          maxLength={RESIDENCE_MAX}
          value={city}
          disabled={busy}
          aria-invalid={failed || undefined}
          onChange={(event) => setCity(event.target.value)}
        />
      </div>
      {failed ? (
        <p className="err" role="alert">
          <Icon name="warn" />
          Город не сохранился
        </p>
      ) : null}
      <div className="form-act">
        <button type="submit" className="btn is-line" disabled={busy || !city.trim()}>
          Сохранить город
        </button>
        <button type="button" className="btn is-quiet" onClick={onClose}>
          Отмена
        </button>
      </div>
    </form>
  );
}

/** «Живу в Москве · Изменить город»; без города — «Город не указан · Указать город». */
export function DesktopCity({ draft }: { readonly draft: ResumeDraft }) {
  const [editing, setEditing] = useState(false);
  const city = residenceCity(draft);
  if (editing) return <CityEditor initial={city ?? ''} onClose={() => setEditing(false)} />;
  const declined = city ? cityIn(city) : null;
  return (
    <div className="who-rows">
      {declined ? (
        <span>
          Живу в <b>{declined}</b>
        </span>
      ) : city ? (
        <span>
          Город: <b>{city}</b>
        </span>
      ) : (
        <span>Город не указан</span>
      )}
      <button type="button" className="btn is-quiet" onClick={() => setEditing(true)}>
        {city ? 'Изменить город' : 'Указать город'}
      </button>
    </div>
  );
}
