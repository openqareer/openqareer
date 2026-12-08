import { useState } from 'react';
import type { Approve } from './feedDraft';
import { approveFeedPosts } from './linkedinQueueApi';

const REASONS: Readonly<Record<string, string>> = {
  not_found: 'черновик не найден',
  already_published: 'уже опубликован',
  already_queued: 'уже в очереди',
  no_slot: 'нет свободного слота ритма',
};

/** «Одобрить» один или все: что не встало в очередь, называется причиной. */
export function useApprove(reload: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // «Повторить» повторяет ту же отправку, а не одобряет все черновики.
  const [last, setLast] = useState<Parameters<Approve>[0]>([]);
  const run: Approve = (ids) => {
    setLast(ids);
    setBusy(true);
    setError(null);
    approveFeedPosts(ids)
      .then(({ results }) => {
        const failed = results.flatMap((result) =>
          result.ok ? [] : [REASONS[result.reason] ?? result.reason],
        );
        if (failed.length)
          setError(`Не всё поставлено в очередь: ${[...new Set(failed)].join(', ')}`);
        reload();
      })
      .catch(() => setError('Не удалось одобрить. Попробуйте ещё раз'))
      .finally(() => setBusy(false));
  };
  return { busy, error, run, retry: () => run(last) };
}
