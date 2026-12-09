import type { ReactNode } from 'react';
import { Icon } from '../kit/Icon';
import { StatusLine } from '../kit/ResultLine';

/** «Повторить» в строке ошибки на месте действия. */
export function RetryButton({
  onClick,
  submit = false,
}: {
  readonly onClick?: () => void;
  readonly submit?: boolean;
}) {
  return (
    <button className="btn is-sm" type={submit ? 'submit' : 'button'} onClick={onClick}>
      <Icon name="repeat" />
      Повторить
    </button>
  );
}

/**
 * Загрузка и сбой целого экрана. На 390 это карточка из макета B821: при загрузке — «скелет»,
 * при сбое — «Повторить» под строкой. На широком экране остаётся только строка состояния.
 */
export function LoadState({
  text,
  retry,
}: {
  readonly text: string;
  /** Есть — это сбой, а не загрузка. */
  readonly retry?: ReactNode;
}) {
  return (
    <div className="dn-load">
      <StatusLine state={retry ? 'err' : 'wait'} text={text} action={retry} />
      {retry ? null : (
        <div className="dn-skel" aria-hidden="true">
          <i />
          <i />
          <i />
        </div>
      )}
    </div>
  );
}
