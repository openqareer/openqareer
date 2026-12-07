import type { ReactNode } from 'react';
import './states-390.css';

/** 390 (галерея состояний g24, g25): карточка с текстом без значка и, если есть, действием. */
export function PlainState(props: {
  readonly text: string;
  /** Тихая подпись вместо обычного текста. */
  readonly dim?: boolean;
  readonly children?: ReactNode;
}) {
  return (
    <section className="lead iv-plain" role="status">
      <p className={props.dim ? 'is-dim' : undefined}>{props.text}</p>
      {props.children}
    </section>
  );
}
