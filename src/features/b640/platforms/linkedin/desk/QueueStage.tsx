import { RowMenu } from '../QueueRowMenu';
import { RhythmPopover } from '../RhythmPopover';
import { queueWhen } from '../rhythmModel';
import type { CommentPlan } from '../useCommentPlan';
import type { StageBlockType } from './CommentsDesk';
import { DeskError, DeskWait } from './DeskPage';

interface BodyProps {
  readonly plan: CommentPlan | null;
  readonly state: 'loading' | 'error' | 'ready';
  readonly reload: () => void;
  readonly reloadPlan: () => void;
}

function QueueBody({ plan, state, reload, reloadPlan }: BodyProps) {
  if (state === 'loading') return <DeskWait text="Загружаем очередь…" />;
  if (state === 'error')
    return <DeskError text="Не удалось загрузить очередь" onRetry={reloadPlan} />;
  if (!plan?.waiting.length)
    return (
      <div className="b6-empty" role="status">
        <p>В очереди пусто</p>
      </div>
    );
  const now = Date.now();
  return (
    <ul className="b6-rows li2-card">
      {plan.waiting.map((item) => (
        <li className="b6-row" key={item.id}>
          <div className="b6-rt">
            <b className="num">{queueWhen(item.scheduledAt, plan.rhythm.timezone, now)}</b>
            <span className="s">{item.text}</span>
          </div>
          <RowMenu item={item} timezone={plan.rhythm.timezone} onChanged={reload} />
        </li>
      ))}
    </ul>
  );
}

/** «В очереди»: когда и какой текст; «Настроить» открывает ритм, меню строки — снять и перенести. */
export function QueueStage({
  plan,
  state,
  summary,
  open,
  Block,
  reload,
  reloadPlan,
}: {
  readonly plan: CommentPlan | null;
  readonly state: 'loading' | 'error' | 'ready';
  readonly summary: string;
  readonly open: boolean;
  readonly Block: StageBlockType;
  readonly reload: () => void;
  readonly reloadPlan: () => void;
}) {
  const items = plan?.waiting ?? [];
  return (
    <Block
      id="queue"
      title="В очереди"
      count={state === 'ready' ? items.length : null}
      summary={summary}
      open={open}
      action={
        plan ? <RhythmPopover rhythm={plan.rhythm} onSaved={reloadPlan} quiet="Настроить" /> : null
      }
    >
      <QueueBody plan={plan} state={state} reload={reload} reloadPlan={reloadPlan} />
    </Block>
  );
}
