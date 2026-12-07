import { useId, useState } from 'react';
import type { SkipReasonId } from '../../../../shared/skipReasons';
import { Button, Dialog, StatusLine, useToast } from '../kit';
import { buildNodePath } from '../routes';
import { useShell } from '../shell/ShellContext';
import { HIDE_REASONS, hideVacancy, unhideVacancy } from '../vacancies/skipApi';

interface ReasonsProps {
  readonly value: SkipReasonId;
  readonly onChange: (reason: SkipReasonId) => void;
}

function Reasons({ value, onChange }: ReasonsProps) {
  const name = useId();
  return (
    <fieldset className="ap-why">
      <legend className="vh">Причина</legend>
      {HIDE_REASONS.map((reason) => (
        <label className="vt-opt" key={reason.id}>
          <input
            type="radio"
            name={name}
            checked={value === reason.id}
            onChange={() => onChange(reason.id)}
          />
          <span className="vt-opt-t">{reason.label}</span>
        </label>
      ))}
    </fieldset>
  );
}

/**
 * Скрытие вакансии, как «Не подходит» в подборке: сервер заодно убирает черновик отклика в архив,
 * а «Вернуть» возвращает и то и другое.
 */
function useSkip(vacancyId: string) {
  const toast = useToast();
  const { navigate } = useShell();
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');
  const undo = () => {
    unhideVacancy(vacancyId).catch(() => toast.show({ text: 'Не удалось вернуть вакансию' }));
  };
  const skip = (reason: SkipReasonId) => {
    setState('busy');
    hideVacancy(vacancyId, reason)
      .then(() => {
        navigate(buildNodePath('o01'));
        toast.show({ text: 'Вакансия скрыта', undo: { label: 'Вернуть', onUndo: undo } });
      })
      .catch(() => setState('failed'));
  };
  return { state, skip };
}

export function SkipFromSend({ vacancyId }: { readonly vacancyId: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<SkipReasonId>(HIDE_REASONS[0]!.id);
  const { state, skip } = useSkip(vacancyId);
  return (
    <>
      <Button variant="quiet" onClick={() => setOpen(true)}>
        Не откликаюсь
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Почему не подходит?"
        footer={
          <Button variant="primary" busy={state === 'busy'} onClick={() => skip(reason)}>
            Скрыть
          </Button>
        }
      >
        <Reasons value={reason} onChange={setReason} />
        {state === 'failed' ? <StatusLine state="err" text="Не удалось скрыть вакансию" /> : null}
      </Dialog>
    </>
  );
}
