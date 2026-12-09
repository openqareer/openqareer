import { useState } from 'react';
import {
  B640_CONNECTION_SEARCH_MAX,
  type B640ConnectionList,
} from '../../../../shared/b640Connections';
import { Button, Icon, InfoTip, Link, useIsMobile } from '../kit';
import { buildNodePath, type B640Node } from '../routes';
import { BlockError, BlockSkeleton } from '../today/parts';
import { ConnectionRows } from './ConnectionRows';
import { connectionGroups, connectionsHeading, connectionsSummary } from './connectionsModel';
import { CONNECTIONS_STEP, useConnections } from './useConnections';
import './profile.css';

const CIRCLES_TIP =
  'Круг 1 — вы знакомы, круг 2 — вас может представить общий контакт, круг 3 — холодный отклик.';

interface ToolsProps {
  readonly query: string;
  readonly onQuery: (value: string) => void;
  readonly pool: boolean;
  readonly onPool: (value: boolean) => void;
}

/** На 390 отметка подборки — чип под поиском, на широком окне — флажок рядом с ним. */
function PoolFilter({ pool, onPool }: Pick<ToolsProps, 'pool' | 'onPool'>) {
  const mobile = useIsMobile();
  if (mobile) {
    return (
      <button
        className="chip ln-chip-pool"
        type="button"
        aria-pressed={pool}
        onClick={() => onPool(!pool)}
      >
        Только компании из подборки
      </button>
    );
  }
  return (
    <div className="check ln-only">
      <input
        id="ln-pool"
        type="checkbox"
        checked={pool}
        onChange={(event) => onPool(event.target.checked)}
      />
      <label htmlFor="ln-pool">Только компании из подборки</label>
    </div>
  );
}

function Tools({ query, onQuery, pool, onPool }: ToolsProps) {
  return (
    <div className="ln-tools">
      <div className="field">
        <label className="vh" htmlFor="ln-q">
          Поиск по связям
        </label>
        <input
          id="ln-q"
          type="text"
          inputMode="search"
          placeholder="Имя или компания"
          maxLength={B640_CONNECTION_SEARCH_MAX}
          value={query}
          onChange={(event) => onQuery(event.target.value)}
        />
      </div>
      <PoolFilter pool={pool} onPool={onPool} />
    </div>
  );
}

function NoContacts() {
  return (
    <div className="actions">
      <Link className="btn is-primary" to={buildNodePath('a03')}>
        <Icon name="linkedin" />
        Подключить LinkedIn
      </Link>
    </div>
  );
}

interface FoundProps {
  readonly list: B640ConnectionList;
  readonly feed: ReturnType<typeof useConnections>;
}

function Found({ list, feed }: FoundProps) {
  const left = list.total - list.items.length;
  const moreFailed = feed.failed === 'more';
  return (
    <>
      {list.items.length > 0 ? (
        <ConnectionRows groups={connectionGroups(list.items)} />
      ) : (
        <p className="mod-text" role="status">
          Никого не нашли
        </p>
      )}
      {left > 0 ? (
        <div className="vl-foot">
          <Button icon="down" busy={feed.busy} onClick={() => void feed.more()}>
            <span>
              {`Показать ещё ${Math.min(CONNECTIONS_STEP, left)} · осталось `}
              <span className="num">{left}</span>
            </span>
          </Button>
        </div>
      ) : null}
      {feed.failed ? (
        <BlockError
          text={moreFailed ? 'Не удалось загрузить ещё связи.' : 'Не удалось загрузить связи.'}
          onRetry={() => (moreFailed ? void feed.more() : feed.retry())}
        />
      ) : null}
    </>
  );
}

interface HeadProps {
  readonly id: string;
  readonly list: B640ConnectionList | null;
}

/** 390: «Мои связи», подсказка про круги и счёт строкой ниже. */
function MobileHead({ id, list }: HeadProps) {
  return (
    <div className="lead-head ln-head-m">
      <h2 className="lead-title" id={id}>
        Мои связи
      </h2>
      <InfoTip label="Круги" text={CIRCLES_TIP} />
      {list ? (
        <p className="ln-sum num">
          {connectionsSummary(list.connections, list.selectionCompanies)}
        </p>
      ) : null}
    </div>
  );
}

function Head({ id, list }: HeadProps) {
  const mobile = useIsMobile();
  // Без связей считать нечего: на обеих ширинах «Связи ещё не подключены».
  if (mobile && list?.connections !== 0) return <MobileHead id={id} list={list} />;
  return (
    <div className="lead-head">
      <h2 className="lead-title is-long" id={id}>
        {list ? connectionsHeading(list.connections, list.selectionCompanies) : 'Связи'}
      </h2>
    </div>
  );
}

/** p11 «Связи»: знакомые по компаниям, круг, путь к письму и черновик; ничего не отправляет. */
export function ConnectionsScreen({ node }: { readonly node: B640Node }) {
  const [query, setQuery] = useState('');
  const [pool, setPool] = useState(false);
  const feed = useConnections(query, pool);
  const { list } = feed;
  // p11b: у экрана без связей свой размер заголовка на 390.
  const titleId = list?.connections === 0 ? 'ln0-title' : 'ln-title';
  return (
    <div className="page" data-b640-node={node.code} data-b640-section={node.section}>
      <div className="col">
        <section className="lead ln-card" aria-labelledby={titleId}>
          <Head id={titleId} list={list} />
          {!list && !feed.failed ? <BlockSkeleton label="Загружаем связи" rows={4} /> : null}
          {!list && feed.failed ? (
            <BlockError text="Не удалось загрузить связи." onRetry={feed.retry} />
          ) : null}
          {list && list.connections > 0 ? (
            <>
              <Tools query={query} onQuery={setQuery} pool={pool} onPool={setPool} />
              <Found list={list} feed={feed} />
            </>
          ) : null}
          {list && list.connections === 0 ? <NoContacts /> : null}
        </section>
      </div>
    </div>
  );
}
