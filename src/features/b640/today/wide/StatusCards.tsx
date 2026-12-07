import { useState } from 'react';
import {
  candidateStatusTitle,
  type CandidateStatusToday,
} from '../../../../../shared/candidateStatus';
import type { StatusSignalAnswer, StatusSignalState } from '../../../../../shared/statusSignal';
import { apiErrorMessage } from '../../../coach/apiClient';
import { Button, InfoTip } from '../../kit';
import { changeStatus, getStatus } from '../../profile/statusChoice';
import { useShell } from '../../shell/ShellContext';
import { revertStatus } from '../statusApi';
import {
  answerStatusSignal,
  getStatusSignal,
  signalStatusPath,
  undoStatusSignalAnswer,
} from '../signalApi';
import { useLoad } from '../useLoad';
import { ErrorCard, Toast } from './cards';

const ANSWERS: readonly (readonly [StatusSignalAnswer, string])[] = [
  ['yes', 'Верно'],
  ['no', 'Нет'],
  ['later', 'Не сейчас'],
];

type SignalStep = StatusSignalAnswer | 'undo';

function useSignal() {
  const { navigate } = useShell();
  const loaded = useLoad(getStatusSignal);
  const [local, setLocal] = useState<StatusSignalState | null>(null);
  const [busy, setBusy] = useState<SignalStep | null>(null);
  /** Несохранённый шаг: «Повторить» отправляет именно его. */
  const [error, setError] = useState<{ readonly text: string; readonly step: SignalStep } | null>(
    null,
  );
  const state = local ?? (loaded.state === 'ready' ? loaded.data : null);
  async function run(step: SignalStep) {
    const signal = state?.signal ?? null;
    if (busy || (step !== 'undo' && !signal)) return;
    setBusy(step);
    setError(null);
    try {
      const next =
        step === 'undo'
          ? await undoStatusSignalAnswer()
          : await answerStatusSignal(signal!.kind, step);
      setLocal(next);
      if (step === 'yes' && signal) navigate(signalStatusPath(signal.suggest));
    } catch (reason) {
      const text = apiErrorMessage(reason, 'Не удалось сохранить ответ. Нажмите ещё раз.');
      setError({ text, step });
      void getStatusSignal().then(setLocal, () => undefined);
    } finally {
      setBusy(null);
    }
  }
  return { state, busy, error, run };
}

/** Макет g07z «Ищете работу?»: вопрос по поведению; статус меняет сам кандидат. */
export function SignalCard({ statusTitle }: { readonly statusTitle: string }) {
  const { state, busy, error, run } = useSignal();
  const refused = state?.answered?.answer === 'no';
  if (!state || (!state.signal && !refused)) return null;
  const signal = state.signal;
  return (
    <>
      {signal ? (
        <section className="td-card td-calm" aria-label="Предложение сменить статус">
          <b className="td-title">
            {`${signal.question.before}${signal.question.accent}${signal.question.after}`}
            <InfoTip label="Почему мы так думаем" text={signal.facts.join(' · ')} />
          </b>
          <p className="td-sub">
            {`Сменим статус на «${candidateStatusTitle(signal.suggest.status, signal.suggest.targetProfession)}» и покажем подборку.`}
          </p>
          <div className="td-calm-acts">
            {ANSWERS.map(([answer, label]) => (
              <Button
                key={answer}
                variant={answer === 'yes' ? 'default' : 'quiet'}
                busy={busy === answer}
                disabled={busy !== null}
                onClick={() => void run(answer)}
              >
                {label}
              </Button>
            ))}
          </div>
        </section>
      ) : null}
      {refused ? (
        <Toast
          text={`Хорошо, оставляем «${statusTitle}»`}
          action="Отменить ответ"
          busy={busy === 'undo'}
          onAction={() => void run('undo')}
        />
      ) : null}
      {error ? <ErrorCard text={error.text} onRetry={() => void run(error.step)} /> : null}
    </>
  );
}

/** Возврат прежнего статуса и отмена этого возврата. */
function useRevert(status: CandidateStatusToday, onChanged: () => void) {
  const [reverted, setReverted] = useState<{
    readonly from: CandidateStatusToday['status'];
    readonly targetProfession: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(step: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await step();
      onChanged();
    } catch (reason) {
      setError(apiErrorMessage(reason, 'Не удалось вернуть прежний статус.'));
    } finally {
      setBusy(false);
    }
  }
  const back = () =>
    run(async () => {
      // Профессию читаем до возврата: «Отменить» должно вернуть и её.
      const before = await getStatus();
      await revertStatus();
      const targetProfession = before.current.targetProfession ?? '';
      setReverted({ from: status.status, targetProfession });
    });
  const again = () =>
    run(async () => {
      const { from, targetProfession } = reverted!;
      await changeStatus({ status: from, targetProfession }, {});
      setReverted(null);
    });
  return { reverted: reverted !== null, busy, error, back, again };
}

/** «Статус: …» после смены и «Статус возвращён: …» после возврата. */
export function StatusToast({
  status,
  onChanged,
}: {
  readonly status: CandidateStatusToday;
  readonly onChanged: () => void;
}) {
  const { reverted, busy, error, back, again } = useRevert(status, onChanged);
  return (
    <>
      {reverted ? (
        <Toast
          text={`Статус возвращён: «${status.title}»`}
          action="Отменить"
          busy={busy}
          onAction={() => void again()}
        />
      ) : status.revert ? (
        <Toast
          text={`Статус: «${status.title}»`}
          action="Вернуть прежний"
          busy={busy}
          onAction={() => void back()}
        />
      ) : null}
      {error ? <ErrorCard text={error} onRetry={() => void (reverted ? again() : back())} /> : null}
    </>
  );
}
