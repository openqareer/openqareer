import { useMemo, useState } from 'react';
import { useCurrencyRates } from '../../../vacancies/useCurrencyRates';
import { useMatchedPool, type MatchedPool } from '../../../vacancies/useMatchedPool';
import { Link } from '../../kit';
import { buildNodePath } from '../../routes';
import { pluralRu, type MoneyCurrency } from '../format';
import { isSaved, useVacancyLinks, type VacancyLinks } from '../vacancyLinks';
import { CountTitle, LoadErrors, LoadingLine } from './ListParts';
import { SERVER_SORT, nextSort, sortItems, type SortState } from './sortModel';
import { useRowInteractions } from './useRowInteractions';
import { TableBlock } from './TableBlock';
import { SavedClosed } from './SavedClosed';
import { savedMissingFromPool, useSavedBeyondPool } from './savedBeyondPool';

const SAVED_WORD = (count: number): string =>
  pluralRu(count, 'сохранённая вакансия', 'сохранённые вакансии', 'сохранённых вакансий');

function EmptySaved() {
  return (
    <section className="sv-empty" role="status">
      <b>Сохранённых вакансий нет</b>
      <p>Сохраните вакансию закладкой в подборке, и она появится здесь</p>
      <Link className="btn is-line" to={buildNodePath('s07')}>
        Перейти в подборку
      </Link>
    </section>
  );
}

/** Подборка читается порциями: пока найдены не все сохранённые, число не называем. */
function isCounting(
  pool: MatchedPool,
  links: VacancyLinks,
  hiddenIds: ReadonlySet<string>,
  found: number,
): boolean {
  if (pool.reading !== true || pool.complete) return false;
  const saved = [...links.byCluster].filter(([id, item]) => isSaved(item) && !hiddenIds.has(id));
  return found < saved.length;
}

function useSavedItems(
  pool: MatchedPool,
  links: VacancyLinks,
  hiddenIds: ReadonlySet<string>,
  sortState: SortState | null,
  rates: ReturnType<typeof useCurrencyRates>,
) {
  return useMemo(
    () =>
      sortItems(
        pool.matched.filter(
          (item) =>
            isSaved(links.byCluster.get(item.cluster.id)) && !hiddenIds.has(item.cluster.id),
        ),
        sortState,
        rates,
      ),
    [pool.matched, links.byCluster, hiddenIds, sortState, rates],
  );
}

function SavedTop(props: {
  pool: MatchedPool;
  links: VacancyLinks;
  count: number;
  counting: boolean;
  waiting: boolean;
}) {
  const { pool, links, count, counting, waiting } = props;
  return (
    <>
      {count > 0 ? (
        <div className="vl-top">
          {counting ? <LoadingLine /> : <CountTitle count={count} word={SAVED_WORD(count)} />}
        </div>
      ) : null}
      <LoadErrors
        pool={pool}
        links={links}
        poolFailed={pool.failed}
        poolText="Сохранённые вакансии не загрузились"
      />
      {waiting ? <LoadingLine text="Загружаем сохранённые вакансии" /> : null}
    </>
  );
}

/** Сохранённые из подборки плюс те, что в неё не попали: живые читаются карточкой, снятые остаются строкой. */
function useSavedRows(
  pool: MatchedPool,
  links: VacancyLinks,
  hiddenIds: ReadonlySet<string>,
  sortState: SortState | null,
  rates: ReturnType<typeof useCurrencyRates>,
) {
  const poolIds = useMemo(
    () => new Set(pool.matched.map((item) => item.cluster.id)),
    [pool.matched],
  );
  const poolDone = !pool.loading && pool.reading !== true && !pool.failed && !links.loading;
  const beyond = useSavedBeyondPool(savedMissingFromPool(links.byCluster, poolIds), poolDone);
  const extra = useMemo(
    () => beyond.flatMap(({ read }) => (read.state === 'ready' ? [read.item] : [])),
    [beyond],
  );
  const closedRows = beyond.filter(({ read }) => read.state === 'closed');
  const items = useSavedItems(
    { ...pool, matched: [...pool.matched, ...extra] },
    links,
    hiddenIds,
    sortState,
    rates,
  );
  const shown = items.length + closedRows.length;
  const waiting =
    shown === 0 &&
    (pool.loading ||
      pool.reading === true ||
      links.loading ||
      beyond.some(({ read }) => read.state === 'loading'));
  return { items, closedRows, shown, waiting };
}

/** Узел v06s: та же таблица по вакансиям, у которых карточка в стадии «сохранено». */
export function SavedScreen() {
  const pool = useMatchedPool();
  const links = useVacancyLinks();
  const rates = useCurrencyRates();
  const rows = useRowInteractions(links);
  const [sortState, setSortState] = useState<SortState | null>(null);
  const { items, closedRows, shown, waiting } = useSavedRows(
    pool,
    links,
    rows.hiddenIds,
    sortState,
    rates,
  );
  const counting = isCounting(pool, links, rows.hiddenIds, items.length);
  const [currency, setCurrency] = useState<MoneyCurrency>('RUB');
  const env = { currency, rates, noRole: false };
  const empty = !waiting && shown === 0 && !pool.failed && !links.failed;
  return (
    <div className="page" data-b640-node="v06s" data-b640-section="vacancies">
      {empty ? <EmptySaved /> : null}
      <section
        className="col vl vt-wrap is-v6"
        {...(counting
          ? { 'aria-label': 'Сохранённые вакансии' }
          : { 'aria-labelledby': 'list-title' })}
      >
        <SavedTop pool={pool} links={links} count={shown} counting={counting} waiting={waiting} />
        {items.length > 0 ? (
          <TableBlock
            items={items}
            env={env}
            sort={sortState ?? SERVER_SORT}
            onSort={(key) => setSortState((current) => nextSort(current ?? SERVER_SORT, key))}
            links={links}
            rows={rows}
            rates={rates}
            currency={{ value: currency, onChange: setCurrency }}
          />
        ) : null}
        <SavedClosed rows={closedRows} />
      </section>
    </div>
  );
}
