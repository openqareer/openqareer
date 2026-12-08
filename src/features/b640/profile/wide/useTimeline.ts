import { useEffect, useRef, useState } from 'react';
import {
  getProfileTimeline,
  type ProfileTimelinePage,
  type ProfileTimelineView,
} from '../../../resume/profileHistoryApi';

export type Timeline =
  | { readonly state: 'loading' }
  | { readonly state: 'error' }
  | { readonly state: 'ready'; readonly data: ProfileTimelinePage };

function appended(before: ProfileTimelinePage, next: ProfileTimelinePage): ProfileTimelinePage {
  const known = new Set(before.entries.map((entry) => entry.id));
  return {
    ...next,
    entries: [...before.entries, ...next.entries.filter((entry) => !known.has(entry.id))],
  };
}

/** Отмечает правку на месте, когда перечитать ленту не удалось. */
function marked(current: Timeline, id: string, reverted: boolean): Timeline {
  if (current.state !== 'ready') return current;
  const entries = current.data.entries.map((entry) =>
    entry.id === id && !('entry' in entry)
      ? { ...entry, revertedAt: reverted ? entry.createdAt : null }
      : entry,
  );
  return { state: 'ready', data: { ...current.data, entries } };
}

/** Читает порцию; `null` — ответ устарел: после запроса начат следующий. */
function useLatestPage(onStart: () => void) {
  const request = useRef(0);
  return async (page: number, view: ProfileTimelineView) => {
    const mine = ++request.current;
    onStart();
    try {
      const data = await getProfileTimeline(page, view);
      return mine === request.current ? { data } : null;
    } catch {
      return mine === request.current ? { data: undefined } : null;
    }
  };
}

/** Порции ленты и отбор «Что показать». */
export function useTimeline() {
  const [view, setView] = useState<ProfileTimelineView>('all');
  const [timeline, setTimeline] = useState<Timeline>({ state: 'loading' });
  const [counts, setCounts] = useState<ProfileTimelinePage['counts']>(undefined);
  const [busy, setBusy] = useState(false);
  const [moreFailed, setMoreFailed] = useState(false);

  function ready(data: ProfileTimelinePage): void {
    setTimeline({ state: 'ready', data });
    setCounts(data.counts);
  }

  const read = useLatestPage(() => {
    setBusy(false);
    setMoreFailed(false);
  });

  async function readFirst(next: ProfileTimelineView): Promise<void> {
    const answer = await read(0, next);
    if (!answer) return;
    if (answer.data) ready(answer.data);
    else setTimeline({ state: 'error' });
  }

  useEffect(() => {
    void readFirst('all');
  }, []);

  // Прежние строки убираются сразу: «Показать ещё» не приклеит к ним другой отбор.
  function choose(next: ProfileTimelineView): void {
    setView(next);
    setTimeline({ state: 'loading' });
    void readFirst(next);
  }

  async function more(): Promise<void> {
    if (busy || timeline.state !== 'ready') return;
    const pending = read(timeline.data.page + 1, view);
    setBusy(true);
    const answer = await pending;
    if (!answer) return;
    setBusy(false);
    if (answer.data) ready(appended(timeline.data, answer.data));
    else setMoreFailed(true);
  }

  // После «Отменить» и «Вернуть» начало ленты читается заново.
  async function changed(id: string, reverted: boolean): Promise<void> {
    const answer = await read(0, view);
    if (!answer) return;
    if (answer.data) ready(answer.data);
    else setTimeline((current) => marked(current, id, reverted));
  }

  return { view, choose, timeline, counts, busy, moreFailed, more, changed };
}
