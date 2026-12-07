import { useRef } from 'react';
import { Icon } from '../../kit';
import { MenuButton, useMenuDismiss } from './RowMenu';
import { useWideList } from './useWideList';

export interface OwnMenuProps {
  readonly id: string;
  readonly title: string;
  readonly onRemove: () => void;
  readonly onClose: () => void;
  /** Адрес вакансии на сайте (g14z «Своя вакансия: меню»). */
  readonly url?: string | undefined;
}

/** «…» своей вакансии на 390: там кнопка корзины скрыта, «Удалить» живёт в окне действий. */
export function OwnMenu({ id, title, onRemove, onClose, url }: OwnMenuProps) {
  const dialog = useRef<HTMLDivElement>(null);
  useMenuDismiss(dialog, 'list', onClose);
  const wide = useWideList();
  const remove = () => {
    onClose();
    onRemove();
  };
  return (
    <>
      <div className="va-m-back" aria-hidden="true" onClick={onClose} />
      <div ref={dialog} className="va-pop va-m is-list" id={`va-m-${id}`} role="dialog" tabIndex={-1} aria-label={`Действия: ${title}`}>
        <span className="grab" aria-hidden="true" />
        {wide ? (
          <p className="vw-own-note">
            <span className="vw-pill is-off">Вы добавили</span>
            Сравнение с одной вакансией, не оценка рынка
          </p>
        ) : null}
        <ul className="va-m-list">
          {url ? (
            <li>
              <a className="va-mi" href={url} target="_blank" rel="noopener noreferrer">
                <Icon name="out" />
                Открыть на сайте
              </a>
            </li>
          ) : null}
          <MenuButton icon="trash" label="Удалить" onClick={remove} />
        </ul>
      </div>
    </>
  );
}
