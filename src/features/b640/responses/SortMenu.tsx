import { useId, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Icon } from '../kit';
import { DEFAULT_SORT, type SortState } from './model/responseList';

const SORT_MENU: readonly { readonly label: string; readonly sort: SortState }[] = [
  { label: 'По сроку действия', sort: DEFAULT_SORT },
  { label: 'По дате отклика', sort: { key: 'sent', direction: 'desc' } },
  { label: 'По компании', sort: { key: 'company', direction: 'asc' } },
];

interface SortMenuProps {
  readonly sort: SortState;
  readonly onPick: (sort: SortState) => void;
}

/** Сортировка для 390: на компьютере сортируют заголовки столбцов. */
export function SortMenu({ sort, onPick }: SortMenuProps) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const closeOnEscape = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape') setOpen(false);
  };
  return (
    <div className="ot-sortm">
      <button
        className="icon-btn ot-sortbtn"
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={closeOnEscape}
      >
        <Icon name="sortasc" />
        <span className="ot-sortbtn-t">Сортировка</span>
      </button>
      <ul
        className="ot-sort-menu"
        id={id}
        role="menu"
        aria-label="Сортировка"
        hidden={!open}
        onKeyDown={closeOnEscape}
      >
        {SORT_MENU.map((item) => (
          <li role="none" key={item.label}>
            <button
              className="ot-sort-i"
              type="button"
              role="menuitemradio"
              aria-checked={item.sort.key === sort.key && item.sort.direction === sort.direction}
              onClick={() => {
                onPick(item.sort);
                setOpen(false);
              }}
            >
              {item.label}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
