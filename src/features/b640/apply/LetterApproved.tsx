import { Button, Icon, ResultLine, StatusLine } from '../kit';
import type { PreviousControls } from './usePreviousLetter';
import { useStateCopy } from './wide/useStateCopy';

/** «Письмо одобрено»; в окне отклика — что уйдёт именно этот текст, и возврат прежнего (g06z). */
export function LetterApproved({ previous }: { readonly previous?: PreviousControls }) {
  const mobile = useStateCopy();
  if (!mobile) return <ResultLine text="Письмо одобрено" />;
  return (
    <>
      <p className="ap-entry" role="status">
        <b>
          <Icon name="check" />
          Письмо одобрено
        </b>
        Уйдёт в этом виде
      </p>
      {previous ? (
        <div className="actions ap-state is-link">
          <Button variant="quiet" busy={previous.busy} onClick={previous.restore}>
            Вернуть прежний
          </Button>
        </div>
      ) : null}
      {previous?.failed ? <StatusLine state="err" text="Прежнее письмо не вернулось" /> : null}
    </>
  );
}
