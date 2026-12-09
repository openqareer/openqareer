import type { ProfileTimelinePage, ProfileTimelineView } from '../../../resume/profileHistoryApi';
import { Button, Link, SegControl } from '../../kit';
import { buildNodePath, type B640Node } from '../../routes';
import { BlockError, BlockSkeleton } from '../../today/parts';
import { ActionRow, EditRow } from './TimelineRows';
import { isAction, timelineCounts, timelineDays, type TimelineDay } from './timelineModel';
import { useTimeline } from './useTimeline';
import './history-wide.css';

const TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;
const VIEWS = [
  { value: 'all', label: 'Всё' },
  { value: 'edits', label: 'Правки профиля' },
  { value: 'actions', label: 'Что сделал openqareer' },
] as const;
const EMPTY: Record<ProfileTimelineView, string> = {
  all: 'Правок пока нет',
  edits: 'Правок пока нет',
  actions: 'Действий пока нет',
};

interface DayProps {
  readonly day: TimelineDay;
  readonly onChanged: (id: string, reverted: boolean) => void;
}

function Day({ day, onChanged }: DayProps) {
  return (
    <section className="hx-w-day" aria-labelledby={`hx-${day.key}`}>
      <h3 id={`hx-${day.key}`}>{day.label}</h3>
      <ul>
        {day.entries.map((entry) =>
          isAction(entry) ? (
            <ActionRow item={entry} key={entry.id} />
          ) : (
            <EditRow entry={entry} day={day.label} onChanged={onChanged} key={entry.id} />
          ),
        )}
      </ul>
    </section>
  );
}

function Nothing({ view }: { readonly view: ProfileTimelineView }) {
  return (
    <div className="vl-empty" role="status">
      <h3 className="vl-empty-t">{EMPTY[view]}</h3>
      {view === 'actions' ? null : (
        <div className="actions">
          <Link className="btn is-primary" to={buildNodePath('s01')}>
            Открыть профиль
          </Link>
        </div>
      )}
    </div>
  );
}

interface ListProps {
  readonly data: ProfileTimelinePage;
  readonly feed: ReturnType<typeof useTimeline>;
}

function List({ data, feed }: ListProps) {
  const left = data.total - data.entries.length;
  if (data.total === 0) return <Nothing view={feed.view} />;
  return (
    <>
      {timelineDays(data.entries, TIME_ZONE, new Date()).map((day) => (
        <Day
          day={day}
          onChanged={(id, reverted) => void feed.changed(id, reverted)}
          key={day.key}
        />
      ))}
      {left > 0 ? (
        <div className="hx-w-rest">
          <Button busy={feed.busy} onClick={() => void feed.more()}>
            {`Показать ещё ${Math.min(data.pageSize, left)}`}
          </Button>
        </div>
      ) : null}
      {feed.moreFailed ? (
        <BlockError text="Не удалось загрузить ещё." onRetry={() => void feed.more()} />
      ) : null}
    </>
  );
}

/** g08h «История» от 1100 px и на 390: правки профиля и дела openqareer одной лентой по дням. */
export function WideHistory({ node }: { readonly node: B640Node }) {
  const feed = useTimeline();
  // Счёт переживает смену отбора; без него (старый сервер) переключателя нет.
  const { timeline, counts } = feed;
  return (
    <div className="page" data-b640-node={node.code} data-b640-section={node.section}>
      <section className="hx-w" aria-labelledby="hx-title">
        <h2 className="vh" id="hx-title">
          История
        </h2>
        {counts ? <p className="hx-w-count">{timelineCounts(counts)}</p> : null}
        {counts ? (
          <SegControl
            label="Что показать"
            name="history-view"
            value={feed.view}
            options={VIEWS}
            onChange={feed.choose}
          />
        ) : null}
        {timeline.state === 'loading' ? <BlockSkeleton label="Загружаем историю" rows={4} /> : null}
        {timeline.state === 'error' ? (
          <BlockError text="Не удалось загрузить историю." onRetry={() => feed.choose(feed.view)} />
        ) : null}
        {timeline.state === 'ready' ? <List data={timeline.data} feed={feed} /> : null}
      </section>
    </div>
  );
}
