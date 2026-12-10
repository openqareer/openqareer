import { useState, type FormEvent } from 'react';
import { apiErrorMessage } from '../../coach/apiClient';
import { FACT_TEXT_MAX } from '../../../../shared/factCorrection';
import { Button, Icon, StatusLine, useToast } from '../kit';
import { correctFact, revertFactCorrection } from './factCorrectionApi';
import { PROFILE_CHANGED } from './profileChanged';

const FAILED = 'Не удалось сохранить. Нажмите ещё раз.';

function announceChange(): void {
  window.dispatchEvent(new Event(PROFILE_CHANGED));
}

interface SaveState {
  readonly busy: boolean;
  readonly error: string | null;
  readonly save: (after: string) => Promise<boolean>;
  readonly clearError: (text: string | null) => void;
}

function useAboutSave(about: string): SaveState {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  async function undo(id: string) {
    try {
      await revertFactCorrection(id);
      announceChange();
      toast.show({ text: 'Правка отменена' });
    } catch {
      toast.show({ text: 'Не удалось отменить правку' });
    }
  }

  async function save(after: string): Promise<boolean> {
    if (busy) return false;
    setBusy(true);
    setError(null);
    try {
      const outcome = await correctFact({ target: { kind: 'about' }, before: about, after });
      announceChange();
      toast.show({
        text: 'Сохранено',
        undo: { label: 'Отменить', onUndo: () => void undo(outcome.id) },
      });
      setBusy(false);
      return true;
    } catch (reason) {
      setError(apiErrorMessage(reason, FAILED));
      setBusy(false);
      return false;
    }
  }
  return { busy, error, save, clearError: setError };
}

interface FormProps {
  readonly about: string;
  readonly onClose: () => void;
}

function AboutForm({ about, onClose }: FormProps) {
  const [text, setText] = useState(about);
  const { busy, error, save, clearError } = useAboutSave(about);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const after = text.trim();
    if (after === about) return onClose();
    if (after === '') return clearError('Напишите хотя бы одну строку.');
    if (await save(after)) onClose();
  }

  return (
    <form className="pf-form mx-edit" aria-label="Правка: О себе" noValidate onSubmit={submit}>
      <div className="pf-f">
        <label htmlFor="mx-about">О себе</label>
        <textarea
          id="mx-about"
          rows={5}
          maxLength={FACT_TEXT_MAX}
          value={text}
          aria-invalid={error ? true : undefined}
          onChange={(event) => setText(event.target.value)}
        />
      </div>
      {error ? <StatusLine state="err" text={error} /> : null}
      <div className="mx-place-acts">
        <Button type="submit" busy={busy}>
          Сохранить
        </Button>
        <button className="btn is-quiet" type="button" onClick={onClose}>
          Отменить
        </button>
      </div>
    </form>
  );
}

/** Правка «О себе» на месте: сохраняется в профиль, запись попадает в «Историю». */
export function AboutEdit({ about }: { readonly about: string }) {
  const [editing, setEditing] = useState(false);
  if (editing) return <AboutForm about={about} onClose={() => setEditing(false)} />;
  return (
    <div className="entry">
      <p className="grow about">{about}</p>
      <button
        className="ib"
        type="button"
        aria-label="Изменить: О себе"
        onClick={() => setEditing(true)}
      >
        <Icon name="edit" />
      </button>
    </div>
  );
}
