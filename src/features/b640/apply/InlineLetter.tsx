import type { MouseEvent } from 'react';
import type { LetterScreenState } from '../../vacancies/vacancyLetterController';
import { Button, useToast } from '../kit';
import type { LetterVariantsState } from './useLetterVariants';
import { VariantButton, VariantSwitch } from './VariantControls';

/** g06s: «Письмо» и листание вариантов одной строкой. */
export function InlineLetterHead({
  variants,
  locked,
}: {
  readonly variants: LetterVariantsState;
  readonly locked: boolean;
}) {
  return (
    <div className="ap-sec-h">
      <h2 id="lt-title">Письмо</h2>
      {locked ? null : <VariantSwitch variants={variants} />}
    </div>
  );
}

/** «Изменить» ставит курсор в текст письма: он правится на месте. */
function focusLetter(event: MouseEvent<HTMLButtonElement>): void {
  event.currentTarget.closest('section')?.querySelector('textarea')?.focus();
}

function CopyLetter({ text }: { readonly text: string }) {
  const toast = useToast();
  const copy = () => {
    const failed = () => toast.show({ text: 'Не получилось скопировать' });
    try {
      void navigator.clipboard
        .writeText(text)
        .then(() => toast.show({ text: 'Письмо скопировано' }))
        .catch(failed);
    } catch {
      failed();
    }
  };
  return (
    <Button variant="quiet" icon="copy" disabled={!text.trim()} onClick={copy}>
      Скопировать письмо
    </Button>
  );
}

/** g06s: одобрить и изменить, ниже — что поменять и скопировать. */
export function InlineLetterActions({
  letter,
  variants,
}: {
  readonly letter: LetterScreenState;
  readonly variants: LetterVariantsState;
}) {
  const { approval, draft } = letter;
  // Два ряда, как в макете: решение о письме, ниже — что с ним ещё сделать.
  return (
    <>
      <div className="ap-acts">
        {approval.saved ? (
          <Button variant="quiet" icon="edit" onClick={approval.reset}>
            Изменить
          </Button>
        ) : (
          <>
            <Button
              icon="check"
              busy={approval.busy || draft.loading}
              disabled={!draft.text.trim()}
              onClick={() => void approval.approve()}
            >
              Одобрить письмо
            </Button>
            <Button variant="quiet" onClick={focusLetter}>
              Изменить
            </Button>
          </>
        )}
      </div>
      <div className="ap-acts">
        {approval.saved ? null : (
          <VariantButton variants={variants} className="btn is-quiet" label="Что поменять" phoneWish />
        )}
        <CopyLetter text={draft.text} />
        {!approval.saved && approval.revert ? (
          <Button variant="quiet" icon="undo" onClick={approval.revert}>
            Вернуть прежний
          </Button>
        ) : null}
      </div>
    </>
  );
}
