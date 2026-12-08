import type { ReactNode } from 'react';
import { Icon, Link } from '../../../kit';
import { buildNodePath } from '../../../routes';
import type { SectionProps } from '../../../sections';
import './desk.css';
import './desk-390.css';

export type DeskTab = 'profile' | 'posts' | 'comments';

const TABS = [
  { id: 'profile', label: 'Профиль', node: 'a03' },
  { id: 'posts', label: 'Посты', node: 'a03b' },
  { id: 'comments', label: 'Комментарии', node: 'a05' },
] as const;

/** Страница LinkedIn на 1440 (linkedin.html): «Профиль / Посты / Комментарии» над содержимым. */
export function DeskPage({
  node,
  tab,
  children,
}: Pick<SectionProps, 'node'> & {
  /** Нет — переключателя нет (LinkedIn не подключён). */
  readonly tab: DeskTab | null;
  readonly children: ReactNode;
}) {
  return (
    <div className="page li2" data-b640-node={node.code} data-b640-section={node.section}>
      {tab ? (
        <nav className="b6-seg" aria-label="LinkedIn">
          {TABS.map((item) => (
            <Link
              key={item.id}
              to={buildNodePath(item.node)}
              {...(tab === item.id ? { 'aria-current': 'page' as const } : {})}
            >
              {item.label}
            </Link>
          ))}
        </nav>
      ) : null}
      {children}
    </div>
  );
}

/** Строка ошибки макета: значок, текст и «Повторить». */
export function DeskError({
  text,
  onRetry,
}: {
  readonly text: string;
  readonly onRetry?: () => void;
}) {
  return (
    <p className="b6-erow" role="alert">
      <Icon name="warn" />
      <span>{text}</span>
      {onRetry ? (
        <button className="btn is-line" type="button" onClick={onRetry}>
          Повторить
        </button>
      ) : null}
    </p>
  );
}

export function DeskWait({ text }: { readonly text: string }) {
  return (
    <p className="b6-erow" role="status" aria-busy="true">
      <span>{text}</span>
    </p>
  );
}
