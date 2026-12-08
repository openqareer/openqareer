import type { ReactNode } from 'react';
import { Icon } from '../kit/Icon';

/** g39z: плашка состояния на телефоне — значок, фраза и действие под ней. */
export function PhoneBanner({
  tone,
  text,
  children,
}: {
  readonly tone: 'ok' | 'warn';
  readonly text: string;
  readonly children?: ReactNode;
}) {
  return (
    <div className={`stx-ban is-${tone}`} role="status">
      <Icon name={tone === 'ok' ? 'checkc' : 'warn'} />
      <p>{text}</p>
      {children}
    </div>
  );
}

/** g39z: карточка ошибки на телефоне с «Повторить». */
export function ErrorCard({ text, onRetry }: { readonly text: string; readonly onRetry: () => void }) {
  return (
    <p className="stx-err" role="alert">
      <Icon name="warn" />
      <span>{text}</span>
      <button className="stx-btn" type="button" onClick={onRetry}>
        Повторить
      </button>
    </p>
  );
}

/** g39z: раздел загружается. */
export function SectionSkeleton() {
  return (
    <div className="stx-skel" aria-hidden="true">
      <i />
      <i />
      <i />
    </div>
  );
}
