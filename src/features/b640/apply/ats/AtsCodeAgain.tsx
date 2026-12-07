import { useAction } from '../../account/consentParts';
import { Button, StatusLine } from '../../kit';
import { buildNodePath } from '../../routes';
import { useShell } from '../../shell/ShellContext';
import type { AtsApplyControls } from './useAtsApply';

/** 390, экран кода (g06z): обе кнопки сразу; ни одна не отправляет отклик сама. */
export function AtsCodeAgain({
  apply,
  disabled,
}: {
  readonly apply: AtsApplyControls;
  readonly disabled: boolean;
}) {
  const { navigate } = useShell();
  const { busy, failed, run } = useAction(() => undefined);
  const off = disabled || busy;
  return (
    <>
      <Button variant="quiet" disabled={off} onClick={() => run(apply.againFromCode)}>
        Отправить снова
      </Button>
      <Button
        variant="quiet"
        disabled={off}
        onClick={() => run(() => apply.notSentFromCode(() => navigate(buildNodePath('o01'))))}
      >
        Не ушёл
      </Button>
      {failed ? <StatusLine state="err" text="Не получилось. Повторите." /> : null}
    </>
  );
}
