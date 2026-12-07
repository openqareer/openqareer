import { useState } from 'react';
import { apiErrorMessage } from '../../coach/apiClient';
import { saveResumeStudioDraft } from '../../resume/resumeApi';
import type { ResumeExperienceInput } from '../../resume/resumeTypes';
import { Icon, StatusLine, useToast } from '../kit';
import { buildNodePath } from '../routes';
import { useShell } from '../shell/ShellContext';
import { freshDraft } from './ExperienceEditScreen';
import { insertEntry, removeEntry } from './experienceRemove';
import { PROFILE_CHANGED } from './profileChanged';

function useDelete(entry: ResumeExperienceInput) {
  const { navigate } = useShell();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function write(next: Parameters<typeof saveResumeStudioDraft>[0]) {
    await saveResumeStudioDraft(next);
    window.dispatchEvent(new Event(PROFILE_CHANGED));
  }

  async function undo(index: number) {
    try {
      await write(insertEntry(await freshDraft(), entry, index));
      toast.show({ text: 'Место работы возвращено' });
    } catch {
      toast.show({ text: 'Не удалось вернуть место работы' });
    }
  }

  async function remove() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const draft = await freshDraft();
      const index = draft.experience.findIndex((item) => item.id === entry.id);
      await write(removeEntry(draft, entry.id));
      toast.show({
        text: 'Место работы удалено',
        undo: { label: 'Отменить', onUndo: () => void undo(index) },
      });
      navigate(buildNodePath('s01'));
    } catch (reason) {
      setError(apiErrorMessage(reason, 'Не удалось удалить. Нажмите ещё раз.'));
      setBusy(false);
    }
  }

  return { busy, error, remove };
}

/** «Удалить место работы» под формой на 390: сразу, с «Отменить» в тосте. */
export function ExperienceDelete({ entry }: { readonly entry: ResumeExperienceInput }) {
  const { busy, error, remove } = useDelete(entry);
  return (
    <div className="pf-del">
      <button
        className="btn is-quiet is-danger"
        type="button"
        disabled={busy}
        onClick={() => void remove()}
      >
        <Icon name="trash" />
        Удалить место работы
      </button>
      {error ? <StatusLine state="err" text={error} /> : null}
    </div>
  );
}
