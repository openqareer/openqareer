import { useContext, useId, useState } from 'react';
import type { HhResumeSummary } from '../../../../shared/hhCandidateSession';
import { apiErrorMessage } from '../../coach/apiClient';
import { Button, StatusLine, useToast } from '../kit';
import { WideApplyView } from './inlineApply';

interface HhResumeSelectProps {
  readonly resumes: readonly HhResumeSummary[];
  readonly selectedId: string | null;
  /** Страница выбранного резюме читается в окне hh.ru. */
  readonly reading: boolean;
  readonly onPick: (resumeId: string) => Promise<void>;
}

/** Выбранное видно сразу, пока выбор сохраняется; сбой возвращает прежнее. */
function usePick(onPick: HhResumeSelectProps['onPick']) {
  const toast = useToast();
  const [picked, setPicked] = useState<string | null>(null);
  const change = async (resumeId: string) => {
    setPicked(resumeId);
    try {
      await onPick(resumeId);
    } catch (reason) {
      toast.show({ text: apiErrorMessage(reason, 'Резюме hh.ru не выбралось. Повторите.') });
    } finally {
      setPicked(null);
    }
  };
  return { picked, change };
}

function BasedOn({ title, onOther }: { readonly title: string; readonly onOther?: () => void }) {
  return (
    <div className="ap-base">
      <p>
        <span>На основе резюме</span>
        <b>{title}</b>
      </p>
      {onOther ? (
        <Button variant="quiet" onClick={onOther}>
          Выбрать другое
        </Button>
      ) : null}
    </div>
  );
}

/** «Резюме hh.ru» (макет o03): каким резюме уйдёт отклик на hh.ru. */
export function HhResumeSelect({ resumes, selectedId, reading, onPick }: HhResumeSelectProps) {
  const id = useId();
  const { picked, change } = usePick(onPick);
  const busy = picked !== null || reading;
  const value = picked ?? selectedId ?? '';
  // v2: выбранное резюме названо строкой, список открывается по «Выбрать другое».
  const wide = useContext(WideApplyView) !== null;
  const [asked, setAsked] = useState(false);
  const title = resumes.find((item) => item.id === value)?.title;
  if (wide && title && !asked && !busy) {
    return (
      <BasedOn title={title} onOther={resumes.length > 1 ? () => setAsked(true) : undefined} />
    );
  }
  return (
    <div className="cv-hh">
      <label className="cv-hh-l" htmlFor={id}>
        Резюме hh.ru
      </label>
      <select
        id={id}
        value={value}
        aria-busy={busy}
        disabled={busy}
        onChange={(event) => void change(event.currentTarget.value)}
      >
        {value ? null : (
          <option value="" disabled>
            Не выбрано
          </option>
        )}
        {resumes.map((item) => (
          <option key={item.id} value={item.id}>
            {item.title}
          </option>
        ))}
      </select>
      {reading ? <StatusLine state="wait" text="Читаем резюме в hh.ru" /> : null}
    </div>
  );
}
