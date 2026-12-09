import type { MoneyCurrency } from '../format';
import { CURRENCY_OPTIONS } from './filterModel';
import { SORT_COLUMNS, type SortKey, type SortState } from './sortModel';

const ORDERS: ReadonlyArray<{ readonly key: SortKey; readonly label: string }> = [
  { key: 'fit', label: 'с большим совпадением' },
  { key: 'money', label: 'с большей зарплатой' },
  { key: 'date', label: 'новые' },
];

export interface PhoneSortRowProps {
  readonly sort: SortState;
  readonly onSetSort: (sort: SortState) => void;
  readonly currency: MoneyCurrency;
  readonly onCurrency: (currency: MoneyCurrency) => void;
}

/** B821 (g14 на 390): порядок и валюта строкой под чипами. Столбец, выбранный в листе, остаётся виден. */
export function PhoneSortRow({ sort, onSetSort, currency, onCurrency }: PhoneSortRowProps) {
  const known = ORDERS.some((order) => order.key === sort.key);
  const column = SORT_COLUMNS.find((entry) => entry.key === sort.key);
  const orders = known
    ? ORDERS
    : [...ORDERS, { key: sort.key, label: `по столбцу «${column?.label ?? ''}»` }];
  return (
    <div className="vm-sort">
      <label>
        Сначала
        <select
          value={sort.key}
          aria-label="Порядок"
          onChange={(event) => onSetSort({ key: event.target.value as SortKey, dir: 'desc' })}
        >
          {orders.map((order) => (
            <option key={order.key} value={order.key}>
              {order.label}
            </option>
          ))}
        </select>
      </label>
      <label>
        Валюта
        <select
          value={currency}
          aria-label="Валюта денег"
          onChange={(event) => onCurrency(event.target.value as MoneyCurrency)}
        >
          {CURRENCY_OPTIONS.map((option) => (
            <option key={option.code} value={option.code}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
