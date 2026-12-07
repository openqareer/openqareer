import type { ReactNode } from 'react';
import type { ApplicationView } from '../../../applications/applicationsApi';
import type { MatchedVacancyItem } from '../../../coach/cabinetTypes';
import { companyLookupKey } from '../../../vacancies/vacancyScreenCollections';
import { Icon, InfoTip } from '../../kit';
import type { MoneyCurrency } from '../format';
import { DetailRow } from './DetailRow';
import { CURRENCY_OPTIONS } from './filterModel';
import { useWideList } from './useWideList';
import { SORT_COLUMNS, type SortKey, type SortState } from './sortModel';
import { appliedOn } from '../vacancyLinks';
import { RowBoundary } from './RowBoundary';
import { VacancyRow, type RowEnv, type RowPick } from './VacancyRow';
import type { MenuView, RowMenuActions } from './RowMenu';

export interface TableMenu {
  readonly id: string;
  readonly view: MenuView;
}

export interface VacancyTableProps {
  readonly items: readonly MatchedVacancyItem[];
  readonly env: RowEnv;
  readonly sort: SortState;
  readonly onSort: (key: SortKey) => void;
  readonly byCluster: ReadonlyMap<string, ApplicationView>;
  readonly wantedKeys: ReadonlySet<string>;
  readonly openId: string | null;
  readonly menu: TableMenu | null;
  readonly moneyTip: string | null;
  readonly actionsFor: (item: MatchedVacancyItem) => RowMenuActions;
  /** Режим «Помочь выбрать»: флажок и причина строки, `undefined` — строка обычная. */
  readonly pickFor?: (item: MatchedVacancyItem) => RowPick | undefined;
  readonly onToggleOpen: (id: string) => void;
  readonly onToggleSaved: (item: MatchedVacancyItem) => void;
  readonly onMenu: (id: string, view: MenuView) => void;
  readonly onCloseMenu: () => void;
  /** Блок скрытых вакансий: отдельный `tbody` над обычными строками. */
  readonly hidden?: ReactNode;
  /** Свои вакансии кандидата (B676): `tbody` первым, над всеми строками. */
  readonly own?: ReactNode;
  readonly currency?: CurrencyPick | undefined;
}

/** Подписи шапки на широком экране по макету v2: две колонки объединены с соседними. */
const WIDE_LABEL: Partial<Record<SortKey, string>> = { role: 'Вакансия', geo: 'Город и формат' };

/** Валюта денег в шапке колонки «Деньги». */
export interface CurrencyPick {
  readonly value: MoneyCurrency;
  readonly onChange: (currency: MoneyCurrency) => void;
}

function CurrencySelect({ value, onChange }: CurrencyPick) {
  return (
    <span className="vw-cur">
      <select aria-label="Валюта денег" value={value} onChange={(event) => onChange(event.target.value as MoneyCurrency)}>
        {CURRENCY_OPTIONS.map((option) => (
          <option key={option.code} value={option.code}>
            {option.code === 'ORIG' ? option.label.toLowerCase() : option.label}
          </option>
        ))}
      </select>
      <Icon name="down" />
    </span>
  );
}

function SortHead({
  column,
  sort,
  onSort,
  tip,
  currency,
}: {
  column: (typeof SORT_COLUMNS)[number];
  sort: SortState;
  onSort: (key: SortKey) => void;
  tip: string | null;
  currency?: CurrencyPick | undefined;
}) {
  const wide = useWideList();
  const on = sort.key === column.key;
  const aria = on ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none';
  const hint = on ? (sort.dir === 'desc' ? 'по убыванию' : 'по возрастанию') : 'сортировать';
  const arrow = on ? `vt-arr${sort.dir === 'asc' ? ' is-asc' : ''}` : 'vt-arr is-idle';
  return (
    <th scope="col" className={`vt-th vt-${column.key}`} aria-sort={aria}>
      <div className="vt-thin">
        <button className={`vt-sort${on ? ' is-on' : ''}`} type="button" aria-label={`${column.label}, ${hint}`} onClick={() => onSort(column.key)}>
          {(wide ? WIDE_LABEL[column.key] : undefined) ?? column.label}
          <Icon name={on ? 'down' : wide ? 'sortasc' : 'swap'} className={arrow} />
        </button>
        {column.key === 'money' && wide && currency ? <CurrencySelect {...currency} /> : null}
        {column.key === 'money' && tip && !wide ? <InfoTip label="Как пересчитаны деньги" text={tip} /> : null}
      </div>
    </th>
  );
}

/** Таблица подборки; на 390 стили макета сами перестраивают её в карточки. */
/**
 * Строка вакансии и её раскрытие, каждое под защитой: сбой одной вакансии (кривые данные
 * источника) заменяет только её строку названием, а не роняет таблицу.
 */
function rowsOf(item: MatchedVacancyItem, props: VacancyTableProps): ReactNode[] {
  const { env, openId, menu } = props;
  const id = item.cluster.id;
  const title = item.cluster.canonicalTitle;
  const open = openId === id;
  const application = props.byCluster.get(id);
  const row = (
    <RowBoundary key={id} title={title}>
      <VacancyRow
        item={item}
        env={env}
        application={application}
        wanted={props.wantedKeys.has(companyLookupKey(item.cluster.canonicalCompany ?? ''))}
        open={open}
        menuView={menu?.id === id ? menu.view : null}
        menuActions={props.actionsFor(item)}
        pick={props.pickFor?.(item)}
        onToggleOpen={() => props.onToggleOpen(id)}
        onToggleSaved={() => props.onToggleSaved(item)}
        onMenu={(view) => props.onMenu(id, view)}
        onCloseMenu={props.onCloseMenu}
      />
    </RowBoundary>
  );
  if (!open) return [row];
  return [
    row,
    <RowBoundary key={`${id}-detail`} title={title}>
      <DetailRow item={item} env={env} responseId={appliedOn(application) ? application?.id : undefined} actions={props.actionsFor(item)} />
    </RowBoundary>,
  ];
}

export function VacancyTable(props: VacancyTableProps) {
  return (
    <div className="vt-scroll">
      <table className="vt">
        <caption className="vh">Вакансии: таблица с сортировкой по столбцам</caption>
        <thead>
          <tr>
            {SORT_COLUMNS.map((column) => (
              <SortHead key={column.key} column={column} sort={props.sort} onSort={props.onSort} tip={props.moneyTip} currency={props.currency} />
            ))}
            <th scope="col" className="vt-th vt-acts-h">
              <span className="vh">Действия</span>
            </th>
          </tr>
        </thead>
        {props.own}
        {props.hidden}
        <tbody>{props.items.flatMap((item) => rowsOf(item, props))}</tbody>
      </table>
    </div>
  );
}
