import { getProfileHistory } from '../../resume/profileHistoryApi';
import { Button, Icon, InfoTip, Link, StatusLine, useIsMobile } from '../kit';
import { useWideList } from '../vacancies/list/useWideList';
import { buildNodePath, type B640Node } from '../routes';
import { BlockError, BlockSkeleton } from '../today/parts';
import { useLoad } from '../today/useLoad';
import { historyDays, historyHeading, type HistoryDay, type HistoryRow } from './historyModel';
import { useHistoryFeed, type FeedState } from './useHistoryFeed';
import { useRowAction } from './useRowAction';
import { WideHistory } from './wide/WideHistory';

const TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;
const HISTORY_TIP =
  'С 2 ноября. Каждая правка профиля записывается с датой. Правки ИИ-консультанта попадают в профиль только после вашего «Верно». «Отменить» возвращает прежнее значение и тоже попадает в историю.';

function loadFirstPage(signal: AbortSignal) {
  return getProfileHistory(0, signal);
}

interface RowProps {
  readonly row: HistoryRow;
  readonly day: string;
  readonly onReverted: (id: string) => void;
}

interface RowDiffProps {
  readonly row: HistoryRow;
  readonly day: string;
  readonly busy: boolean;
  readonly onReapply: () => void;
}

function RowDiff({ row, day, busy, onReapply }: RowDiffProps) {
  return (
    <>
      <p className="hx-diff">
        <s className="hx-was">{row.was}</s>
        <Icon name="right" label="стало" />
        <span className="hx-now">{row.now}</span>
      </p>
      {row.reverted ? (
        <p className="res-row hx-res" role="status">
          <Icon name="check" />
          <span className="res-t">Отменено</span>
          {row.reappliable ? (
            <button
              className="res-act"
              type="button"
              disabled={busy}
              aria-label={`Вернуть: ${row.what}, ${day}`}
              onClick={onReapply}
            >
              Вернуть
            </button>
          ) : null}
        </p>
      ) : null}
    </>
  );
}

function Row({ row, day, onReverted }: RowProps) {
  const { state, revert, reapply } = useRowAction(row, onReverted);

  return (
    <li className="hx-row">
      <details className="hx-it" open>
        <summary className="hx-sum">
          <span className="hx-what">{row.what}</span>
          <Icon name="down" className="hx-chev" />
        </summary>
        <RowDiff row={row} day={day} busy={state === 'busy'} onReapply={reapply} />
        {row.revertable ? (
          <button
            className="btn is-quiet hx-undo"
            type="button"
            disabled={state === 'busy'}
            aria-busy={state === 'busy' || undefined}
            aria-label={`Отменить: ${row.what}, ${day}`}
            onClick={revert}
          >
            Отменить
          </button>
        ) : null}
        {typeof state === 'object' ? <StatusLine state="err" text={state.error} /> : null}
      </details>
    </li>
  );
}

function Days({
  days,
  onReverted,
}: {
  readonly days: readonly HistoryDay[];
  readonly onReverted: (id: string) => void;
}) {
  return (
    <>
      {days.map((day) => (
        <section className="hx-day" aria-labelledby={`hx-${day.key}`} key={day.key}>
          <h3 className="hx-d" id={`hx-${day.key}`}>
            {day.label}
          </h3>
          <ul className="hx-rows">
            {day.rows.map((row) => (
              <Row row={row} day={day.label} onReverted={onReverted} key={row.id} />
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}

/** p10b: правок ещё нет. */
function Empty() {
  return (
    <>
      <h2 className="lead-title" id="hx-title">
        История
      </h2>
      <div className="vl-empty" role="status">
        <p className="vl-empty-t">Правок пока нет</p>
        <div className="actions">
          <Link className="btn is-primary" to={buildNodePath('s01')}>
            <Icon name="profile" />
            Открыть профиль
          </Link>
        </div>
      </div>
    </>
  );
}

function History({ first }: { readonly first: FeedState }) {
  const { feed, busy, failed, more, markReverted } = useHistoryFeed(first);
  const left = feed.total - feed.entries.length;
  if ((feed.sources?.all ?? feed.total) === 0) return <Empty />;
  return (
    <>
      <div className="lead-head hx-head">
        <h2 className="lead-title" id="hx-title">
          История
        </h2>
        <p className="hx-count">{historyHeading(feed.sources?.all ?? feed.total)}</p>
        <InfoTip label="Как ведётся история" text={HISTORY_TIP} />
      </div>
      <Days
        days={historyDays(feed.entries, TIME_ZONE)}
        onReverted={(id) => void markReverted(id)}
      />
      {left > 0 ? (
        <div className="actions">
          <Button icon="down" busy={busy} onClick={() => more()}>
            {`Показать ещё ${Math.min(20, left)}`}
          </Button>
        </div>
      ) : null}
      {failed ? (
        <BlockError text="Не удалось загрузить ещё правки." onRetry={() => more()} />
      ) : null}
    </>
  );
}

/** p10 «История»: правки профиля по дням, «Отменить» у каждой, по 20 на порцию. */
export function HistoryScreen({ node }: { readonly node: B640Node }) {
  const wide = useWideList();
  const mobile = useIsMobile();
  return wide || mobile ? <WideHistory node={node} /> : <NarrowHistory node={node} />;
}

function NarrowHistory({ node }: { readonly node: B640Node }) {
  const first = useLoad(loadFirstPage);
  return (
    <div className="page" data-b640-node={node.code} data-b640-section={node.section}>
      <div className="col col-wide">
        <section className="lead hx" aria-labelledby="hx-title">
          {first.state === 'loading' ? (
            <>
              <h2 className="lead-title" id="hx-title">
                История
              </h2>
              <BlockSkeleton label="Загружаем историю" rows={4} />
            </>
          ) : null}
          {first.state === 'error' ? (
            <>
              <h2 className="lead-title" id="hx-title">
                История
              </h2>
              <BlockError text="Не удалось загрузить историю." onRetry={first.retry} />
            </>
          ) : null}
          {first.state === 'ready' ? <History first={first.data} /> : null}
        </section>
      </div>
    </div>
  );
}
