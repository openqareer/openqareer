import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../kit';
import { useModalFocus } from '../kit/useModalFocus';

interface MobileSheetProps {
  readonly open: boolean;
  readonly title: string;
  readonly onClose: () => void;
  readonly children: ReactNode;
}

/**
 * Нижний лист окна отклика (390). Как `Dialog`, стоит в корне `.b640` (иначе изоляция модального
 * окна гасит и сам лист), но содержимое не размонтируется при закрытии: собранное резюме и
 * набранное письмо остаются на месте.
 */
export function MobileSheet({ open, title, onClose, children }: MobileSheetProps) {
  const titleId = useId();
  const anchor = useRef<HTMLSpanElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const backRef = useRef<HTMLDivElement>(null);
  const [host, setHost] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    setHost(anchor.current?.closest<HTMLElement>('.b640') ?? null);
  }, []);
  // Esc сначала закрывает то, что раскрыто внутри листа (меню «Скачать», «Что поменять»).
  const onEscape = () => {
    if (!dialogRef.current?.querySelector('[aria-expanded="true"]')) onClose();
  };
  useModalFocus(open && host !== null, { host, dialog: dialogRef, back: backRef }, onEscape);
  return (
    <>
      <span ref={anchor} hidden />
      {host
        ? createPortal(
            <>
              <div ref={backRef} className="pf-back" aria-hidden="true" onClick={onClose} hidden={!open} />
              <div
                ref={dialogRef}
                className="pf-dialog ap-sheet"
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
                tabIndex={-1}
                hidden={!open}
              >
                <span className="grab" aria-hidden="true" />
                <div className="pf-dh">
                  <h2 id={titleId}>{title}</h2>
                  <button className="icon-btn" type="button" aria-label="Закрыть" onClick={onClose}>
                    <Icon name="close" />
                  </button>
                </div>
                <div className="pf-db">{children}</div>
              </div>
            </>,
            host,
          )
        : null}
    </>
  );
}
