import { useCallback, useEffect, useRef, useState } from 'react';
import { voicesAwaitConfirmation } from '../../../../server/domain/interviewDebriefView';
import { analyzeDebrief, type DebriefData } from './data/debriefApi';

/** Разбор запускается сам, когда запись готова; повтор — по кнопке. */
export function useAnalysis(data: DebriefData | null, replace: (next: DebriefData) => void) {
  const [busy, setBusy] = useState(false);
  const asked = useRef(false);
  // Пока идёт разбор, кандидат может сохранить отзыв: сбой не должен вернуть прежний снимок.
  const latest = useRef(data);
  useEffect(() => {
    latest.current = data;
  }, [data]);
  const run = useCallback(async () => {
    if (!data) return;
    setBusy(true);
    try {
      replace({ ...data, debrief: await analyzeDebrief(data.response.id) });
    } catch {
      const now = latest.current ?? data;
      if (now.debrief)
        replace({ ...now, debrief: { ...now.debrief, analysis: { status: 'failed' } } });
    } finally {
      setBusy(false);
    }
  }, [data, replace]);
  const needed =
    data?.debrief?.recording?.status === 'ready' &&
    data.debrief.analysis.status === 'none' &&
    !voicesAwaitConfirmation(data.debrief.voices);
  useEffect(() => {
    if (!needed || asked.current) return;
    asked.current = true;
    void run();
  }, [needed, run]);
  return { busy, run };
}
