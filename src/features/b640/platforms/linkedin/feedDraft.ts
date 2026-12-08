import { useState } from 'react';
import type { FeedPostItem } from '../../../../../shared/b640FeedComments';
import { updateDraft } from '../../../today/linkedinDraftApi';
import { skipFeedPost } from './linkedinQueueApi';

export type Approve = (ids: readonly string[]) => void;

/** «Одобрить» сохраняет правку и ставит в очередь; «Пропустить» снимает пост с ленты. */
export function useFeedDraft({
  post,
  approve,
  onChanged,
  text,
}: {
  readonly post: FeedPostItem;
  readonly approve: Approve;
  readonly onChanged: () => void;
  readonly text: string;
}) {
  const [error, setError] = useState<{ readonly text: string; readonly retry: () => void } | null>(
    null,
  );
  const run = (action: () => Promise<void>, failure: string) => {
    setError(null);
    action().catch(() => setError({ text: failure, retry: () => run(action, failure) }));
  };
  const onApprove = () =>
    run(async () => {
      if (text !== post.comment) await updateDraft(post.draftId, { text });
      approve([post.draftId]);
    }, 'Не удалось сохранить правку');
  const onSkip = () =>
    run(async () => {
      await skipFeedPost(post.draftId);
      onChanged();
    }, 'Не удалось пропустить пост');
  return { error, onApprove, onSkip };
}
