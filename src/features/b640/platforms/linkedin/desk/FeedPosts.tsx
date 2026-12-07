import { useState } from 'react';
import type { FeedPostItem } from '../../../../../../shared/b640FeedComments';
import { Icon } from '../../../kit';
import { VariantButton, VariantSwitch } from '../../../apply/VariantControls';
import { Fields, useBringPost } from '../BringPost';
import { useFeedDraft, type Approve } from '../FeedCard';
import { usePostVariants } from '../usePostVariants';
import { DeskError, DeskWait } from './DeskPage';

const TITLE_MAX = 80;

export const postTitle = (post: FeedPostItem): string => {
  const excerpt = post.postExcerpt.trim();
  if (!excerpt) return 'Пост из ленты';
  return excerpt.length > TITLE_MAX ? `${excerpt.slice(0, TITLE_MAX)}…` : excerpt;
};

interface CardProps {
  readonly post: FeedPostItem;
  readonly approve: Approve;
  readonly onChanged: () => void;
}

/** Раскрытый пост ленты: начало поста, черновик комментария и три действия. */
export function PostCard({ post, approve, onChanged }: CardProps) {
  const [text, setText] = useState(post.comment);
  const id = `dr-${post.draftId}`;
  const draft = post.state === 'draft';
  const actions = useFeedDraft({ post, approve, onChanged, text });
  const variants = usePostVariants('comment', post.draftId, {
    draftText: post.comment,
    text,
    setText,
  });
  return (
    <section className="li2-card b6-feed" aria-label="Комментарий к посту">
      <h3>{postTitle(post)}</h3>
      {post.postExcerpt.length > TITLE_MAX ? <p className="b6-now">{post.postExcerpt}</p> : null}
      {post.postUrl ? (
        <a className="btn is-quiet" href={post.postUrl} target="_blank" rel="noopener noreferrer">
          Открыть в LinkedIn
        </a>
      ) : null}
      <div className="field">
        <label htmlFor={id}>Черновик от ИИ</label>
        <textarea
          id={id}
          rows={3}
          readOnly={!draft}
          value={text}
          onChange={(event) => setText(event.currentTarget.value)}
        />
      </div>
      {actions.error ? <DeskError text={actions.error.text} onRetry={actions.error.retry} /> : null}
      <div className="b6-acts">
        {draft ? (
          <>
            <button className="btn is-primary" type="button" onClick={actions.onApprove}>
              Одобрить
            </button>
            <VariantButton variants={variants} className="btn is-line" />
            <VariantSwitch variants={variants} label="Варианты комментария" />
          </>
        ) : null}
        {draft || (post.state === 'approved' && !post.scheduledAt) ? (
          <button className="btn is-quiet" type="button" onClick={actions.onSkip}>
            Пропустить
          </button>
        ) : null}
      </div>
    </section>
  );
}

/** «Добавить пост»: пост приносит кандидат, платформа ленту не читает. */
export function Bring({ onCreated }: { readonly onCreated: () => void }) {
  const { text, url, setText, setUrl, phase, submit } = useBringPost(onCreated);
  return (
    <details className="b6-bring">
      <summary className="btn is-quiet">
        <Icon name="plus" />
        Добавить пост
      </summary>
      <form onSubmit={(event) => void submit(event)}>
        <Fields text={text} url={url} setText={setText} setUrl={setUrl} />
        {phase.kind === 'error' ? (
          <DeskError text={phase.text} onRetry={() => void submit()} />
        ) : null}
        {phase.kind === 'busy' ? <DeskWait text="Готовим комментарий…" /> : null}
        <button
          className="btn is-line"
          type="submit"
          disabled={!text.trim() || phase.kind === 'busy'}
        >
          <Icon name="plus" />
          Подготовить комментарий
        </button>
      </form>
    </details>
  );
}
