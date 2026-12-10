import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon';
import { useModalFocus } from './useModalFocus';

export interface DialogProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly title: string;
  /** Значок рядом с заголовком («ⓘ»). */
  readonly titleExtra?: ReactNode;
  /** Строка под заголовком в шапке (g08s). */
  readonly subtitle?: ReactNode;
  readonly children: ReactNode;
  /** Подвал: главная и вторая кнопка. */
  readonly footer?: ReactNode;
  /** Класс-модификатор окна из макета: ширина и раскладка (`v4-text-dlg`). */
  readonly className?: string;
}

interface HeadProps {
  readonly id: string;
  readonly title: string;
  readonly titleExtra: ReactNode;
  readonly subtitle: ReactNode;
  readonly onClose: () => void;
}

function DialogHead({ id, title, titleExtra, subtitle, onClose }: HeadProps) {
  return (
    <div className="pf-dh">
      {subtitle ? (
        <div className="pf-dt">
          <h2 id={id}>{title}</h2>
          <p className="pf-dsub">{subtitle}</p>
        </div>
      ) : (
        <h2 id={id}>{title}</h2>
      )}
      {titleExtra}
      <button className="icon-btn" type="button" aria-label="Закрыть" onClick={onClose}>
        <Icon name="close" />
      </button>
    </div>
  );
}

/**
 * Окно на 1440/1176 и нижний лист на 390. Рисуется внутри корня `.b640`:
 * стили действуют только под ним. Фокус уходит в окно и возвращается на открывшую кнопку.
 */
export function Dialog(props: DialogProps) {
  const { open, onClose, title, titleExtra, subtitle, children, footer, className } = props;
  const titleId = useId();
  const anchor = useRef<HTMLSpanElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const backRef = useRef<HTMLDivElement>(null);
  const [host, setHost] = useState<HTMLElement | null>(null);

  useLayoutEffect(() => {
    setHost(anchor.current?.closest<HTMLElement>('.b640') ?? null);
  }, []);

  const shown = open && host !== null;
  useModalFocus(shown, { host, dialog: dialogRef, back: backRef }, onClose);

  return (
    <>
      <span ref={anchor} hidden />
      {shown
        ? createPortal(
            <>
              <div ref={backRef} className="pf-back" aria-hidden="true" onClick={onClose} />
              <div
                ref={dialogRef}
                className={className ? `pf-dialog ${className}` : 'pf-dialog'}
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
                tabIndex={-1}
              >
                <span className="grab" aria-hidden="true" />
                <DialogHead
                  id={titleId}
                  title={title}
                  titleExtra={titleExtra}
                  subtitle={subtitle}
                  onClose={onClose}
                />
                <div className="pf-db">{children}</div>
                {footer ? <div className="pf-df">{footer}</div> : null}
              </div>
            </>,
            host,
          )
        : null}
    </>
  );
}
