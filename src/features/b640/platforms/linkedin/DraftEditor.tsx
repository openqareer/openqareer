/** Сохранение черновика поста. В LinkedIn платформа ничего не отправляет: кандидат публикует сам. */
import { useRef, useState } from 'react';
import { ResultLine, StatusLine } from '../../kit';
import { updateDraft, type LinkedinDraft } from '../../../today/linkedinDraftApi';
import { LiError } from './LiError';
import { enqueueDraft } from './linkedinQueueApi';

type Save = 'idle' | 'busy' | 'done' | 'error';

export function SaveStatus({
  save,
  dirty,
  onRetry,
}: {
  readonly save: Save;
  readonly dirty: boolean;
  readonly onRetry: () => void;
}) {
  if (save === 'busy') return <StatusLine state="wait" text="Сохраняем…" />;
  if (save === 'done' && !dirty) return <ResultLine text="Сохранено" />;
  if (save === 'error') return <LiError text="Не удалось сохранить" onRetry={onRetry} />;
  return null;
}

export function useDraftActions(
  draft: LinkedinDraft,
  text: string,
  after: { readonly onChanged: () => void; readonly onPlaced: (scheduledAt: string) => void },
) {
  const { onChanged, onPlaced } = after;
  const [save, setSave] = useState<Save>('idle');
  const last = useRef<() => void>(() => undefined);

  async function run(action: () => Promise<void>, done: () => void) {
    last.current = () => void run(action, done);
    setSave('busy');
    try {
      await action();
      done();
    } catch {
      setSave('error');
    }
  }

  const saved = () => {
    setSave('done');
    onChanged();
  };
  const set = async (update: Parameters<typeof updateDraft>[1]) =>
    void (await updateDraft(draft.id, update));
  const approve = async () => {
    if (text !== draft.text) await set({ text });
    await set({ status: 'approved' });
    onPlaced((await enqueueDraft(draft.id)).scheduledAt);
  };
  const on = {
    approve: () => void run(approve, onChanged),
    save: () => void run(() => set({ text }), saved),
    reject: () => void run(() => set({ status: 'rejected' }), onChanged),
  };
  return { save, setSave, on, retry: () => last.current() };
}
