import { useState, type ReactNode } from 'react';
import type { FeedPostItem } from '../../../../../../shared/b640FeedComments';
import { Icon, Link } from '../../../kit';
import { buildNodePath } from '../../../routes';
import { useShell } from '../../../shell/ShellContext';
import { useLoad } from '../../../today/useLoad';
import type { Approve } from '../feedDraft';
import { TOPICS_PATH } from '../topics';
import { useApprove } from '../useApprove';
import { listFeedPosts } from '../linkedinQueueApi';
import { commentsToday, nextText } from '../rhythmModel';
import { useCommentPlan, type CommentPlan } from '../useCommentPlan';
import { useJournal, type Journal } from '../../journal/useJournal';
import { DeskError, DeskWait } from './DeskPage';
import { Bring, PostCard } from './FeedPosts';
import { splitExcerpt } from './postText';
import { QueueStage } from './QueueStage';
import { SentStage, sentSummary } from './SentStage';

const PAGE = 20;
export type Stage = 'new' | 'queue' | 'sent';

const STAGE_PATH: Readonly<Record<Stage, string>> = {
  new: buildNodePath('a05'),
  queue: `${buildNodePath('a05')}?stage=queue`,
  sent: `${buildNodePath('a05')}?stage=sent`,
};

/** Свёрнутая стадия — строка-ссылка, открытая — заголовок и содержимое. */
export function StageBlock({
  id,
  title,
  count,
  summary,
  open,
  action,
  children,
}: {
  readonly id: Stage;
  readonly title: string;
  readonly count: number | null;
  readonly summary: string;
  readonly open: boolean;
  readonly action?: ReactNode;
  readonly children: ReactNode;
}) {
  const titleId = `rw-${id}`;
  const heading = (
    <h2 id={titleId}>
      {title} {count === null ? null : <span className="num">· {count}</span>}
    </h2>
  );
  if (!open)
    return (
      <section className="rw-st" aria-labelledby={titleId}>
        <Link className="rw-st-h is-link" to={STAGE_PATH[id]}>
          {heading}
          <span className="s">{summary}</span>
          <Icon name="down" />
        </Link>
      </section>
    );
  return (
    <section className="rw-st is-open" aria-labelledby={titleId}>
      <div className="rw-st-h">
        {heading}
        <span className="rw-st-r">
          <span className="s">{summary}</span>
          {action}
        </span>
      </div>
      {children}
    </section>
  );
}

function FeedMenu({
  ids,
  approve,
}: {
  readonly ids: readonly string[];
  readonly approve: Approve;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="lk-menu">
      <button
        className="ib"
        type="button"
        aria-label="Ещё действия: комментарии"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <Icon name="more" />
      </button>
      <ul className="lk-menu-l" role="menu" hidden={!open}>
        {ids.length > 1 ? (
          <li role="none">
            <button
              role="menuitem"
              type="button"
              onClick={() => (setOpen(false), approve(ids.slice(0, PAGE)))}
            >
              Одобрить все
            </button>
          </li>
        ) : null}
        <li role="none">
          <Link role="menuitem" to={TOPICS_PATH}>
            Изменить темы
          </Link>
        </li>
      </ul>
    </div>
  );
}

/** Новые посты: один раскрыт, остальные строками «Подготовить комментарий». */
function NewPosts({
  posts,
  approve,
  reload,
}: {
  readonly posts: readonly FeedPostItem[];
  readonly approve: Approve;
  readonly reload: () => void;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const [shown, setShown] = useState(PAGE);
  const current = posts.find((post) => post.draftId === picked) ?? posts[0];
  const rest = posts.filter((post) => post !== current);
  if (!current)
    return (
      <section className="li2-card b6-nc">
        <h3>Новых постов нет</h3>
        <div className="li2-pin">
          <Link className="btn is-primary" to={TOPICS_PATH}>
            Изменить темы
          </Link>
        </div>
      </section>
    );
  return (
    <>
      <PostCard key={current.draftId} post={current} approve={approve} onChanged={reload} />
      {rest.length ? (
        <ul className="b6-rows li2-card">
          {rest.slice(0, shown).map((post) => (
            <li className="b6-row" key={post.draftId}>
              <div className="b6-rt">
                <b>{splitExcerpt(post.postExcerpt).title}</b>
              </div>
              <button className="btn is-line" type="button" onClick={() => setPicked(post.draftId)}>
                Подготовить комментарий
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {rest.length > shown ? (
        <button className="btn is-quiet" type="button" onClick={() => setShown(shown + PAGE)}>
          Показать ещё
        </button>
      ) : null}
    </>
  );
}

function todayText(plan: CommentPlan | null): string {
  if (!plan) return '';
  const today = commentsToday(plan.rhythm.comments, plan.rhythm.timezone, plan.items, Date.now());
  return today ? `Сегодня осталось ${today.left} из ${today.total}` : '';
}

function queueText(plan: CommentPlan | null): string {
  const first = plan?.waiting[0];
  return first && plan
    ? `Следующий: ${nextText(first.scheduledAt, plan.rhythm.timezone, Date.now())}`
    : '';
}

interface StagesProps {
  readonly stage: Stage;
  readonly posts: readonly FeedPostItem[];
  readonly plan: CommentPlan | null;
  readonly planState: 'loading' | 'error' | 'ready';
  readonly journal: Journal;
  readonly reload: () => void;
  readonly reloadPlan: () => void;
}

function Stages({ stage, posts, plan, planState, journal, reload, reloadPlan }: StagesProps) {
  const approve = useApprove(reload);
  const fresh = posts.filter((post) => post.state === 'draft' || post.state === 'approved');
  const open = fresh.filter((post) => post.state === 'draft').map((post) => post.draftId);
  const page = journal.data.state === 'ready' ? journal.data.page : null;
  return (
    <div className="rw-stages">
      <StageBlock
        id="new"
        title="Новые посты"
        count={fresh.length}
        summary={todayText(plan)}
        open={stage === 'new'}
        action={fresh.length ? <FeedMenu ids={open} approve={approve.run} /> : null}
      >
        {approve.error ? <DeskError text={approve.error} onRetry={approve.retry} /> : null}
        <NewPosts posts={fresh} approve={approve.run} reload={reload} />
        <Bring onCreated={reload} />
      </StageBlock>
      <QueueStage
        plan={plan}
        state={planState}
        summary={queueText(plan)}
        open={stage === 'queue'}
        Block={StageBlock}
        reload={reload}
        reloadPlan={reloadPlan}
      />
      <StageBlock
        id="sent"
        title="Отправленные"
        count={page ? page.total : null}
        summary={sentSummary(page)}
        open={stage === 'sent'}
      >
        <SentStage journal={journal} />
      </StageBlock>
    </div>
  );
}

export type StageBlockType = typeof StageBlock;

const readFeed = () => listFeedPosts();

function stageOf(search: string): Stage {
  const stage = new URLSearchParams(search).get('stage');
  return stage === 'queue' || stage === 'sent' ? stage : 'new';
}

/** linkedin.html «Комментарии»: новые посты, очередь и отправленные одной страницей. */
export function CommentsDesk() {
  const load = useLoad(readFeed);
  const { plan, state: planState, reload: reloadPlan } = useCommentPlan();
  const journal = useJournal();
  const { search } = useShell();
  const reload = () => (load.retry(), reloadPlan());
  if (load.state === 'loading') return <DeskWait text="Загружаем комментарии…" />;
  if (load.state === 'error')
    return <DeskError text="Не удалось загрузить комментарии" onRetry={load.retry} />;
  return (
    <Stages
      stage={stageOf(search ?? '')}
      posts={load.data.items}
      plan={plan}
      planState={planState}
      journal={journal}
      reload={reload}
      reloadPlan={reloadPlan}
    />
  );
}
