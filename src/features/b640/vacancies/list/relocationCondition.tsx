import { useCallback, useEffect, useRef, useState } from 'react';
import { getDecisionProfile, putDecisionProfile } from '../../../coach/coachApi';
import { Icon, useToast } from '../../kit';

export const RELOCATION_HELP_LABEL = 'Только где помогают с переездом';

/**
 * B839: условие профиля, по которому подборку режет сервер. Отдаёт «снять», пока оно включено,
 * и `undefined`, когда выключено. Профиль не прочитался — как соседние необязательные чтения.
 */
export function useRelocationCondition(
  refresh: (() => void) | undefined,
): (() => void) | undefined {
  const [on, setOn] = useState(false);
  const saving = useRef(false);
  const toast = useToast();
  useEffect(() => {
    let alive = true;
    getDecisionProfile().then(
      (profile) => alive && setOn(profile?.relocationHelpOnly === true),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, []);
  const drop = useCallback(async () => {
    if (saving.current) return;
    saving.current = true;
    try {
      // Профиль читаем заново: пока список открыт, условия могли поменять в другой вкладке.
      const profile = await getDecisionProfile();
      if (profile) await putDecisionProfile({ ...profile, relocationHelpOnly: false });
      setOn(false);
      refresh?.();
    } catch {
      toast.show({ text: 'Не удалось снять условие. Попробуйте ещё раз.' });
    } finally {
      saving.current = false;
    }
  }, [refresh, toast]);
  return on ? () => void drop() : undefined;
}

/** Чип включённого условия в ряду фильтров широкого экрана. */
export function RelocationHelpChip({ onDrop }: { onDrop: () => void }) {
  return (
    <span className="vw-chip is-x">
      <span>{RELOCATION_HELP_LABEL}</span>
      <button
        className="vw-cx"
        type="button"
        aria-label={`Убрать: ${RELOCATION_HELP_LABEL}`}
        onClick={onDrop}
      >
        <Icon name="close" />
      </button>
    </span>
  );
}

/** Тот же чип в ряду выбранных фильтров уже 1100. */
export function RelocationHelpItem({ onDrop }: { onDrop: () => void }) {
  return (
    <li>
      <span className="vt-chip">
        {RELOCATION_HELP_LABEL}
        <button type="button" aria-label={`Убрать: ${RELOCATION_HELP_LABEL}`} onClick={onDrop}>
          <Icon name="close" />
        </button>
      </span>
    </li>
  );
}

/** Пусто при включённом условии: причина одной фразой и «Снять условие». */
export function EmptyByCondition({ wide, onDrop }: { wide: boolean; onDrop: () => void }) {
  const text = `С условием «${RELOCATION_HELP_LABEL}» вакансий нет`;
  return (
    <div className={wide ? 'vw-card vw-state' : 'vl-empty'} role="status">
      {wide ? <b>{text}</b> : <p className="vl-empty-t">{text}</p>}
      {wide ? (
        <button className="btn is-line" type="button" onClick={onDrop}>
          Снять условие
        </button>
      ) : (
        <div className="vl-empty-a">
          <button className="btn is-primary" type="button" onClick={onDrop}>
            Снять условие
          </button>
        </div>
      )}
    </div>
  );
}
