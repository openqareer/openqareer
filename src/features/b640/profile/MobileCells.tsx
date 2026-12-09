import type { ReactNode } from 'react';
import { Icon, Link, type IconName } from '../kit';

interface GroupProps {
  readonly title: string;
  /** Число или итог справа от подписи группы. */
  readonly value?: string;
  readonly foot?: string | null;
  readonly children: ReactNode;
}

/** Группа ячеек 390: подпись, белый блок, пояснение под ним. */
export function MobileGroup({ title, value, foot, children }: GroupProps) {
  return (
    <section className="pf-m-grp" aria-label={title}>
      <h2 className="pf-m-gh">
        {title}
        {value ? <span className="num">{value}</span> : null}
      </h2>
      {children}
      {foot ? <p className="pf-m-gf num">{foot}</p> : null}
    </section>
  );
}

/** «Ещё N» последней ячейкой: раскрывает остаток списка на месте. */
export function MoreCell({
  count,
  onClick,
}: {
  readonly count: number;
  readonly onClick: () => void;
}) {
  return (
    <li>
      <button type="button" className="pf-m-cell is-more" onClick={onClick}>
        <span className="pf-m-ct">
          <b className="num">{`Ещё ${count}`}</b>
        </span>
        <Icon name="down" className="pf-m-chev" />
      </button>
    </li>
  );
}

interface CellProps {
  readonly to: string;
  readonly title: string;
  readonly sub?: string | null;
  readonly value?: string | null;
  readonly icon?: IconName;
  readonly chevron?: boolean;
  readonly label?: string;
}

/** Ячейка-переход: значок, название и подпись, значение, шеврон. */
export function Cell({ to, title, sub, value, icon, chevron = true, label }: CellProps) {
  return (
    <li>
      <Link className="pf-m-cell" to={to} aria-label={label}>
        {icon ? <Icon name={icon} className="pf-m-ci" /> : null}
        <span className="pf-m-ct">
          <b>{title}</b>
          {sub ? <small className="num">{sub}</small> : null}
        </span>
        {value ? <span className="pf-m-cv">{value}</span> : null}
        {chevron ? <Icon name="right" className="pf-m-chev" /> : null}
      </Link>
    </li>
  );
}
