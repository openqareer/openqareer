// Общая таблица «Подборки» и «Сохранённых»: стили узкой области грузятся вместе с ней.
import './list.css';
import './list-m.css';
import './wide.css';
import { useEffect, type ReactNode } from 'react';
import type { CurrencyRates } from '../../../../../shared/currencyRates';
import type { MatchedVacancyItem } from '../../../coach/cabinetTypes';
import { rememberClusters } from '../../shell/vacancyNames';
import type { VacancyLinks } from '../vacancyLinks';
import { ratesTipText } from './ratesNote';
import type { SortKey, SortState } from './sortModel';
import type { RowInteractions } from './useRowInteractions';
import { useWideList } from './useWideList';
import { VacancyTable, type CurrencyPick } from './VacancyTable';
import type { RowEnv, RowPick } from './VacancyRow';

export interface TableBlockProps {
  readonly items: readonly MatchedVacancyItem[];
  readonly env: RowEnv;
  readonly sort: SortState;
  readonly onSort: (key: SortKey) => void;
  readonly links: VacancyLinks;
  readonly rows: RowInteractions;
  readonly rates?: CurrencyRates;
  readonly hidden?: ReactNode;
  readonly own?: ReactNode;
  readonly pickFor?: (item: MatchedVacancyItem) => RowPick | undefined;
  readonly currency?: CurrencyPick | undefined;
  /** «Помочь выбрать»: главная кнопка одна, сама первая строка не раскрывается. */
  readonly collapsed?: boolean;
}

/** Таблица подборки с общим состоянием строк: раскрытие, окно действий, ☆. */
export function TableBlock({ items, env, sort, onSort, links, rows, rates, hidden, own, pickFor, currency, collapsed }: TableBlockProps) {
  // g14: на широком экране первая строка раскрыта, пока кандидат сам ничего не раскрывал.
  const wide = useWideList();
  const first = wide && !collapsed ? (items[0]?.cluster.id ?? null) : null;
  const openId = rows.openId === undefined ? first : rows.openId;
  // Отклик, открытый из строки, называет вакансию с первого кадра.
  useEffect(() => rememberClusters(items), [items]);
  return (
    <VacancyTable
      items={items}
      env={env}
      sort={sort}
      onSort={onSort}
      byCluster={links.byCluster}
      wantedKeys={rows.wantedKeys}
      openId={openId}
      menu={rows.menu}
      moneyTip={ratesTipText(rates)}
      actionsFor={rows.actionsFor}
      pickFor={pickFor}
      onToggleOpen={(id) => rows.setOpen(id === openId ? null : id)}
      onToggleSaved={rows.toggleSaved}
      onMenu={rows.openMenu}
      onCloseMenu={rows.closeMenu}
      hidden={hidden}
      own={own}
      currency={currency}
    />
  );
}
