import { useContext, type MouseEvent, type ReactNode } from 'react';
import type { LetterScreenState } from '../../vacancies/vacancyLetterController';
import { Button, useToast } from '../kit';
import type { LetterVariantsState } from './useLetterVariants';
import type { ApplyApprovalState } from './usePreviousLetter';
import { VariantButton, VariantSwitch } from './VariantControls';
import { WideApplyView } from './inlineApply';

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
  // g06: на hh.ru письмо уходит само, кнопка копирования короткая.
  const short = useContext(WideApplyView) === 'hh';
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
    <Button
      variant="quiet"
      icon={short ? undefined : 'copy'}
      disabled={!text.trim()}
      onClick={copy}
    >
      {short ? 'Скопировать' : 'Скопировать письмо'}
    </Button>
  );
}

type ActionsProps = {
  readonly letter: LetterScreenState;
  readonly variants: LetterVariantsState;
};

/** Решение о письме: одобрить или изменить. */
function Decision({ letter }: Pick<ActionsProps, 'letter'>) {
  const { approval, draft } = letter;
  if (approval.saved) {
    return (
      <Button
        variant="quiet"
        icon="edit"
        disabled={(approval as ApplyApprovalState).previous?.busy === true}
        onClick={approval.reset}
      >
        Изменить
      </Button>
    );
  }
  return (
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
  );
}

function Rewrite({ letter, variants }: ActionsProps) {
  if (letter.approval.saved) return null;
  return (
    <VariantButton variants={variants} className="btn is-quiet" label="Что поменять" phoneWish />
  );
}

function Copying({ letter }: ActionsProps) {
  const { approval, draft } = letter;
  return (
    <>
      <CopyLetter text={draft.text} />
      {!approval.saved && approval.revert ? (
        <Button variant="quiet" icon="undo" onClick={approval.revert}>
          Вернуть прежний
        </Button>
      ) : null}
    </>
  );
}

/** Что с письмом ещё сделать. */
function Extras(props: ActionsProps) {
  return (
    <>
      <Rewrite {...props} />
      <Copying {...props} />
    </>
  );
}

/** Действия письма: на 390 два ряда (g06s), от 768 px — один (v2). */
export function InlineLetterActions(props: ActionsProps): ReactNode {
  const wide = useContext(WideApplyView);
  // v2 g06: на hh.ru все действия одним рядом; на сайте компании копирование — вторым.
  if (wide === 'hh') {
    return (
      <div className="ap-acts">
        <Decision letter={props.letter} />
        <Extras {...props} />
      </div>
    );
  }
  if (wide === 'site') {
    return (
      <>
        <div className="ap-acts">
          <Decision letter={props.letter} />
          <Rewrite {...props} />
        </div>
        <div className="ap-acts">
          <Copying {...props} />
        </div>
      </>
    );
  }
  return (
    <>
      <div className="ap-acts">
        <Decision letter={props.letter} />
      </div>
      <div className="ap-acts">
        <Extras {...props} />
      </div>
    </>
  );
}
