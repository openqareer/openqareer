import type { ReactNode } from 'react';
import { Icon } from '../../../kit';

/** Ошибка на месте: значок, что не вышло, «Повторить». */
export function ErrorRow({
  text,
  onRetry,
}: {
  readonly text: string;
  readonly onRetry: () => void;
}) {
  return (
    <p className="vc2-err" role="alert">
      <Icon name="warn" />
      {text}
      <button className="btn vc2-line" type="button" onClick={onRetry}>
        Повторить
      </button>
    </p>
  );
}

/** Состояние карточки: короткий заголовок, объяснение и одно действие. */
export function Notice({
  title,
  text,
  children,
}: {
  readonly title: string;
  readonly text: string;
  readonly children?: ReactNode;
}) {
  return (
    <section className="vc2-card vc2-notice" role="status">
      <p>
        <b>{title}</b>
        {text}
      </p>
      {children}
    </section>
  );
}

export function Skeleton({ label }: { readonly label: string }) {
  return (
    <section className="vc2-card vc2-reading" role="status" aria-busy="true">
      <p>{label}</p>
      <div className="vc2-skel" aria-hidden="true">
        <i />
        <i />
        <i />
      </div>
    </section>
  );
}
