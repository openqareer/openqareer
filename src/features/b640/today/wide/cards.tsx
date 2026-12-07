import type { ReactNode } from 'react';
import { Button, Icon, Link } from '../../kit';
import { pressSend } from '../../apply/applyIntent';

/** Общие карточки «Сегодня» на 1440: действие-ссылка, загрузка, ошибка и плашка ответа. */

export function Go({
  to,
  label,
  kind = 'quiet',
}: {
  readonly to: string;
  readonly label: string;
  readonly kind?: 'primary' | 'line' | 'quiet';
}) {
  const style = kind === 'primary' ? 'is-primary is-lg' : kind === 'line' ? 'is-line' : 'is-quiet';
  return (
    <Link className={`btn ${style}`} to={to} onClick={() => pressSend({ label }, to)}>
      {label}
    </Link>
  );
}

export function LoadingCard({ label }: { readonly label: string }) {
  return (
    <section className="td-card" role="status" aria-busy="true">
      <p className="td-sub td-skel-t">{label}</p>
      <div className="td-skel" aria-hidden="true">
        <i />
        <i />
        <i />
      </div>
    </section>
  );
}

export function ErrorCard({
  text,
  onRetry,
}: {
  readonly text: string;
  readonly onRetry: () => void;
}) {
  return (
    <section className="td-card">
      <p className="td-err" role="alert">
        <Icon name="warn" />
        <span>{text}</span>
        <button className="btn is-line" type="button" onClick={onRetry}>
          Повторить
        </button>
      </p>
    </section>
  );
}

export function Toast({
  text,
  action,
  busy,
  onAction,
}: {
  readonly text: string;
  readonly action: string;
  readonly busy?: boolean;
  readonly onAction: () => void;
}) {
  return (
    <div className="td-toast" role="status">
      <span>{text}</span>
      <Button variant="quiet" busy={busy ?? false} onClick={onAction}>
        {action}
      </Button>
    </div>
  );
}

/** Спокойная карточка состояния: заголовок, пояснение и одно контурное действие. */
export function CalmCard({
  title,
  text,
  children,
}: {
  readonly title: ReactNode;
  readonly text: string;
  readonly children: ReactNode;
}) {
  return (
    <section className="td-card td-calm">
      <b className="td-title">{title}</b>
      <p className="td-sub">{text}</p>
      <div className="td-calm-acts">{children}</div>
    </section>
  );
}
