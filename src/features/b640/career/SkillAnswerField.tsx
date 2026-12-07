import { useEffect, useId } from 'react';
import { useVoiceInput } from '../voice/useVoiceInput';
import { Icon, InfoTip, useToast } from '../kit';

const TIP = 'Ответ остаётся у вас — в профиль попадёт только итог.';

export interface SkillAnswerFieldProps {
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly disabled?: boolean;
  /** 1440 (career-skills.html): диктовка подписанной кнопкой под полем, без значка «i». */
  readonly desk?: boolean;
}

/** Поле ответа с диктовкой: сказанное дописывается к тексту. */
export function SkillAnswerField({ value, onChange, disabled, desk }: SkillAnswerFieldProps) {
  const id = useId();
  const dictation = useVoiceInput(onChange);
  const toast = useToast();
  useEffect(() => {
    const text = dictation.denied ? 'Нет доступа к микрофону' : dictation.notice;
    if (text) toast.show({ text });
  }, [dictation.denied, dictation.notice, toast]);
  const recording = dictation.recording || dictation.settling;
  const toggle = () => (recording ? dictation.stop() : dictation.start(value));
  const micLabel = recording ? 'Остановить запись' : 'Надиктовать';
  return (
    <div className="field">
      <label htmlFor={id}>
        Ваш ответ
        {desk ? null : <InfoTip label="Пояснение" text={TIP} />}
      </label>
      <div className="fld-mic">
        <textarea
          id={id}
          rows={desk ? 6 : undefined}
          value={value}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
        />
        {dictation.supported && !desk ? (
          <button
            className={recording ? 'icon-btn mic-btn is-rec' : 'icon-btn mic-btn'}
            type="button"
            aria-label={micLabel}
            onClick={toggle}
          >
            <Icon name="mic" />
          </button>
        ) : null}
      </div>
      {dictation.supported && desk ? (
        <button className="btn is-quiet sk-mic" type="button" onClick={toggle}>
          <Icon name="mic" />
          {micLabel}
        </button>
      ) : null}
    </div>
  );
}
