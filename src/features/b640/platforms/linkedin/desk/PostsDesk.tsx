import { useState, type ChangeEvent } from 'react';
import type { LinkedinDraft } from '../../../../today/linkedinDraftApi';
import { Icon, Link } from '../../../kit';
import { buildNodePath } from '../../../routes';
import { useShell } from '../../../shell/ShellContext';
import {
  VariantButton,
  VariantSwitch,
  type VariantControlsState,
} from '../../../apply/VariantControls';
import { formatDay, formatSlot, formatSlotLong } from '../../format';
import { SaveStatus, useDraftActions } from '../DraftEditor';
import { draftsOfKind } from '../linkedinModel';
import { NewPostView } from '../NewPostView';
import { StrategyView } from '../StrategyView';
import { PostTip } from '../PostTip';
import { usePostVariants } from '../usePostVariants';
import { useLinkedinDrafts } from '../useLinkedinDrafts';
import { rhythmText, useLinkedinPlan, type LinkedinPlan } from '../useLinkedinPlan';
import { DeskError, DeskWait } from './DeskPage';

const PAGE = 20;

type Pill = { readonly label: string; readonly tone: string };

function pill(status: LinkedinDraft['status']): Pill {
  if (status === 'approved') return { label: 'в очереди', tone: '' };
  if (status === 'published') return { label: 'опубликован', tone: ' is-off' };
  return { label: status === 'copied' ? 'скопирован' : 'черновик', tone: ' is-warn' };
}

function Row({ post, slot }: { readonly post: LinkedinDraft; readonly slot?: string }) {
  const tag = pill(post.status);
  const when = post.status === 'published' ? formatDay(post.publishedAt) : formatSlot(slot);
  return (
    <li className="b6-row">
      <Link className="b6-rt" to={`${buildNodePath('a03b')}?post=${encodeURIComponent(post.id)}`}>
        <h3 className="b6-rh">
          <b>{post.topic}</b>
        </h3>
        {when ? <span className="s num">{when}</span> : null}
      </Link>
      <span className={`li2-pill${tag.tone}`}>{tag.label}</span>
    </li>
  );
}

function List({
  posts,
  plan,
}: {
  readonly posts: readonly LinkedinDraft[];
  readonly plan: LinkedinPlan;
}) {
  const [shown, setShown] = useState(PAGE);
  if (!posts.length)
    return (
      <div className="b6-empty" role="status">
        <p>Постов пока нет</p>
      </div>
    );
  return (
    <>
      <ul className="b6-rows li2-card" aria-label="Посты">
        {posts.slice(0, shown).map((post) => (
          <Row key={post.id} post={post} slot={plan.slots.get(post.id)} />
        ))}
      </ul>
      {posts.length > shown ? (
        <button className="btn is-quiet" type="button" onClick={() => setShown(shown + PAGE)}>
          Показать ещё
        </button>
      ) : null}
    </>
  );
}

function When({ post, plan }: { readonly post: LinkedinDraft; readonly plan: LinkedinPlan }) {
  const slot = formatSlotLong(plan.slots.get(post.id) ?? null);
  const done = post.status === 'published' ? formatDay(post.publishedAt) : null;
  const when = [done ?? slot, rhythmText(plan.rhythm)].filter(Boolean).join(' · ');
  if (!when) return null;
  return (
    <dl className="b6-when">
      <div>
        <dt>Когда</dt>
        <dd className="num">{when}</dd>
      </div>
    </dl>
  );
}

function DraftButtons({
  actions,
  variants,
  dirty,
}: {
  readonly actions: ReturnType<typeof useDraftActions>;
  readonly variants: VariantControlsState;
  readonly dirty: boolean;
}) {
  return (
    <div className="b6-acts">
      {/* Пока открыто «Что поменять», главная кнопка на экране одна — в окошке (g31n). */}
      <div className={variants.wishOpen ? 'li2-own' : 'li2-pin'}>
        <button
          className={variants.wishOpen ? 'btn is-line' : 'btn is-primary'}
          type="button"
          disabled={actions.save === 'busy'}
          onClick={actions.on.approve}
        >
          Одобрить и поставить в план
        </button>
      </div>
      <VariantButton variants={variants} className="btn is-line" counter />
      <VariantSwitch variants={variants} label="Варианты поста" />
      {dirty ? (
        <button className="btn is-quiet" type="button" onClick={actions.on.save}>
          Сохранить
        </button>
      ) : null}
      <button className="btn is-quiet" type="button" onClick={actions.on.reject}>
        Не публиковать
      </button>
    </div>
  );
}

interface DraftProps {
  readonly post: LinkedinDraft;
  readonly plan: LinkedinPlan;
  readonly onChanged: () => void;
  readonly onPlaced: (scheduledAt: string) => void;
}

/** linkedin.html «Черновик поста». Запланированный и опубликованный открываются без правки. */
function Draft({ post, plan, onChanged, onPlaced }: DraftProps) {
  const [text, setText] = useState(post.text);
  const dirty = text !== post.text;
  const open = post.status === 'draft' || post.status === 'copied';
  const actions = useDraftActions(post, text, { onChanged, onPlaced });
  const variants = usePostVariants(post.kind, post.id, { draftText: post.text, text, setText });
  const edit = (event: ChangeEvent<HTMLTextAreaElement>) => {
    setText(event.target.value);
    actions.setSave('idle');
  };
  return (
    <section className="li2-card b6-draft" aria-labelledby="po-title">
      <h2 className="q-title" id="po-title">
        {post.topic}
        <PostTip />
      </h2>
      <div className="field">
        <label htmlFor="po-text">Черновик от ИИ</label>
        <textarea id="po-text" rows={5} value={text} readOnly={!open} onChange={edit} />
      </div>
      <When post={post} plan={plan} />
      {open ? (
        <DraftButtons actions={actions} variants={variants} dirty={dirty} />
      ) : (
        <Link className="btn is-quiet" to={buildNodePath('a03b')}>
          К постам
        </Link>
      )}
      <SaveStatus save={actions.save} dirty={dirty} onRetry={actions.retry} />
    </section>
  );
}

function Bar() {
  return (
    <div className="rw-bar">
      <Link className="btn is-quiet" to={`${buildNodePath('a03b')}?view=strategy`}>
        Настроить стратегию
      </Link>
      <div className="li2-pin">
        <Link className="btn is-primary" to={`${buildNodePath('a03b')}?view=new`}>
          <Icon name="plus" />
          Новый пост
        </Link>
      </div>
    </div>
  );
}

function Posts() {
  const load = useLinkedinDrafts();
  const { plan, retry: reloadPlan } = useLinkedinPlan();
  const { search, navigate } = useShell();
  const [placed, setPlaced] = useState<string | null>(null);
  const params = new URLSearchParams(search ?? '');
  const back = () => navigate(buildNodePath('a03b'));
  const onPlaced = (scheduledAt: string) => {
    setPlaced(scheduledAt);
    reloadPlan();
    back();
  };
  if (load.state === 'loading') return <DeskWait text="Загружаем посты…" />;
  if (load.state === 'error')
    return <DeskError text="Не удалось загрузить посты" onRetry={load.retry} />;
  const posts = draftsOfKind(load.data, 'post');
  const current = posts.find((post) => post.id === params.get('post'));
  if (current)
    return (
      <Draft
        key={current.id}
        post={current}
        plan={plan}
        onChanged={load.retry}
        onPlaced={onPlaced}
      />
    );
  return (
    <>
      {placed ? (
        <p className="b6-res" role="status">
          <Icon name="checkc" />
          <span>{`Поставили в план: ${formatSlotLong(placed) ?? ''}`}</span>
        </p>
      ) : null}
      <h2 className="vh">Посты</h2>
      <Bar />
      <List posts={posts} plan={plan} />
    </>
  );
}

/** linkedin.html «Посты»: список, черновик, «Стратегия» и «Новый пост». */
export function PostsDesk() {
  const { search, navigate } = useShell();
  const view = new URLSearchParams(search ?? '').get('view');
  const back = () => navigate(buildNodePath('a03b'));
  if (view === 'strategy') return <StrategyView onDone={back} />;
  // g31m → g31e: подготовленный черновик открывается сразу.
  const opened = (id?: string) =>
    navigate(`${buildNodePath('a03b')}${id ? `?post=${encodeURIComponent(id)}` : ''}`);
  if (view === 'new') return <NewPostView onDone={opened} />;
  return <Posts />;
}
