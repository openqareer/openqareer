import { useEffect, useId, useRef, useState } from 'react';
import type { SkipReasonId } from '../../../../../../shared/skipReasons';
import { Icon } from '../../../kit';
import { HIDE_REASONS, hideVacancy, unhideVacancy } from '../../skipApi';

type Step = 'closed' | 'menu' | 'reasons';
type Result =
  | { readonly kind: 'hidden' }
  | { readonly kind: 'copied' }
  | { readonly kind: 'failed'; readonly text: string };

export interface MoreMenuProps {
  readonly vacancyId: string;
  readonly title: string;
}

function useMore(vacancyId: string, title: string) {
  const [step, setStep] = useState<Step>('closed');
  const [result, setResult] = useState<Result>();
  const finish = (work: Promise<unknown>, done: Result | undefined, failed: string) => {
    setStep('closed');
    work.then(
      () => setResult(done),
      () => setResult({ kind: 'failed', text: failed }),
    );
  };
  return {
    step,
    setStep,
    result,
    hide: (reason: SkipReasonId) =>
      finish(hideVacancy(vacancyId, reason), { kind: 'hidden' }, 'Не удалось скрыть вакансию'),
    restore: () => finish(unhideVacancy(vacancyId), undefined, 'Не удалось вернуть вакансию'),
    share: () =>
      finish(
        Promise.resolve().then(() =>
          navigator.clipboard.writeText(`${title}\n${window.location.href}`),
        ),
        { kind: 'copied' },
        'Не удалось скопировать ссылку',
      ),
  };
}

/** Закрытие по Esc и щелчку мимо меню. */
function useDismiss(open: boolean, close: () => void) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && close();
    const onDown = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) close();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [open, close]);
  return root;
}

function Outcome({
  result,
  onRestore,
}: {
  readonly result: Result;
  readonly onRestore: () => void;
}) {
  return (
    <p className="vc2-more-res" role="status">
      {result.kind === 'hidden' ? (
        <>
          Скрыта из подборки
          <button className="btn is-quiet" type="button" onClick={onRestore}>
            Вернуть
          </button>
        </>
      ) : result.kind === 'copied' ? (
        'Ссылка скопирована'
      ) : (
        result.text
      )}
    </p>
  );
}

/** «…»: «Не подходит» с причиной и «Поделиться». */
export function MoreMenu({ vacancyId, title }: MoreMenuProps) {
  const more = useMore(vacancyId, title);
  const id = useId();
  const open = more.step !== 'closed';
  const root = useDismiss(open, () => more.setStep('closed'));
  return (
    <div className="vc2-more" ref={root}>
      <button
        className="vc2-ib"
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label="Ещё: не подходит, скрыть, поделиться"
        onClick={() => more.setStep(open ? 'closed' : 'menu')}
      >
        <Icon name="more" />
      </button>
      {open ? (
        <div className="vc2-menu" role="menu" id={id}>
          {more.step === 'menu' ? (
            <>
              <button role="menuitem" type="button" onClick={() => more.setStep('reasons')}>
                Не подходит
              </button>
              <button role="menuitem" type="button" onClick={more.share}>
                Поделиться
              </button>
            </>
          ) : (
            HIDE_REASONS.map((reason) => (
              <button
                role="menuitem"
                type="button"
                key={reason.id}
                onClick={() => more.hide(reason.id)}
              >
                {reason.label}
              </button>
            ))
          )}
        </div>
      ) : null}
      {more.result ? <Outcome result={more.result} onRestore={more.restore} /> : null}
    </div>
  );
}
