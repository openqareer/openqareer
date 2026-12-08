import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MobileSheet } from '../apply/MobileSheet';
import { Icon } from '../kit/Icon';
import { useScreenActive } from '../kit/screenActive';
import { useIsMobile } from '../kit/useMediaQuery';
import { buildNodePath } from '../routes';
import { Link } from '../shell/Link';

/** d02 на 390 (макет B821): в шапке «Добавить цель» и «Ещё» с загрузкой KPI. */
export function GoalsHeadActions() {
  const mobile = useIsMobile();
  const active = useScreenActive();
  const anchor = useRef<HTMLSpanElement>(null);
  const [topbar, setTopbar] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    const root = anchor.current?.closest<HTMLElement>('.b640');
    setTopbar(root?.querySelector<HTMLElement>('.topbar') ?? null);
  }, [mobile]);
  if (!mobile) return null;
  return (
    <>
      <span ref={anchor} hidden />
      {topbar && active
        ? createPortal(
            <div className="mob-acts dn-head-acts">
              <Link className="icon-btn" to={buildNodePath('d02b')} aria-label="Добавить цель">
                <Icon name="plus" />
              </Link>
              <button
                className="icon-btn"
                type="button"
                aria-label="Ещё действия: цели"
                aria-haspopup="dialog"
                aria-expanded={open}
                onClick={() => setOpen(true)}
              >
                <Icon name="more" />
              </button>
            </div>,
            topbar,
          )
        : null}
      {open && active ? (
        <MobileSheet open title="Цели и показатели" onClose={() => setOpen(false)}>
          <Link className="btn dn-sheet-row" to={buildNodePath('d02k')}>
            <Icon name="upload" />
            Загрузить KPI
          </Link>
        </MobileSheet>
      ) : null}
    </>
  );
}
