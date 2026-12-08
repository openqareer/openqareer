import { useState, type FormEvent } from 'react';
import { createFeedPost } from './linkedinQueueApi';
import { draftErrorText } from './useLinkedinDrafts';

type Phase = { readonly kind: 'idle' | 'busy' } | { readonly kind: 'error'; readonly text: string };

export function Fields({
  text,
  url,
  setText,
  setUrl,
}: {
  readonly text: string;
  readonly url: string;
  readonly setText: (value: string) => void;
  readonly setUrl: (value: string) => void;
}) {
  return (
    <>
      <div className="field">
        <label htmlFor="fp-text">Текст поста</label>
        <textarea
          id="fp-text"
          rows={4}
          maxLength={3000}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      </div>
      <div className="field">
        <label htmlFor="fp-url">Ссылка на пост, если есть</label>
        <input
          id="fp-url"
          type="text"
          inputMode="url"
          value={url}
          onChange={(event) => setUrl(event.target.value)}
        />
      </div>
    </>
  );
}

/** Принесённый пост: поля, отправка и ошибка. */
export function useBringPost(onCreated: () => void) {
  const [text, setText] = useState('');
  const [url, setUrl] = useState('');
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    if (!text.trim()) return;
    setPhase({ kind: 'busy' });
    try {
      await createFeedPost({ text: text.trim(), ...(url.trim() ? { url: url.trim() } : {}) });
      setText('');
      setUrl('');
      setPhase({ kind: 'idle' });
      onCreated();
    } catch (error) {
      setPhase({ kind: 'error', text: draftErrorText(error) });
    }
  }
  return { text, url, setText, setUrl, phase, submit };
}
