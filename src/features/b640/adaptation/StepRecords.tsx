import { useEffect, useState } from 'react';
import type { CareerDiaryEntry } from '../../../../shared/careerDiaryEntries';
import { listEntries } from '../diary/diaryApi';
import { InfoTip } from '../kit/InfoTip';
import { dayLabel } from './adaptationModel';

/** «Пропуск ждали неделю: без него замер по чужим данным» → заголовок и пояснение. */
export function splitRecord(text: string): readonly [string, string] {
  const match = /^(.+?)(?::\s+|\.\s+)(.+)$/su.exec(text.trim());
  return match ? [match[1]!, match[2]!] : [text.trim().replace(/\.$/u, ''), ''];
}

function useStepRecord(from: string, to: string): CareerDiaryEntry | null {
  const [record, setRecord] = useState<CareerDiaryEntry | null>(null);
  useEffect(() => {
    let active = true;
    listEntries().then(
      (feed) => {
        if (!active) return;
        const inside = feed.items.filter((entry) => entry.date >= from && entry.date <= to);
        setRecord([...inside].sort((a, b) => b.date.localeCompare(a.date))[0] ?? null);
      },
      // Без ленты шаг работает как прежде: блока «Из записей» нет.
      () => active && setRecord(null),
    );
    return () => {
      active = false;
    };
  }, [from, to]);
  return record;
}

/** d01b на 390: последняя запись, сделанная в дни этого шага. */
export function StepRecords({ from, to }: { readonly from: string; readonly to: string }) {
  const record = useStepRecord(from, to);
  if (!record?.text) return null;
  const [head, rest] = splitRecord(record.text);
  const day = `Запись ${dayLabel(record.date)}`;
  return (
    <div className="dn-fs ap-records">
      <h3>Из записей</h3>
      <p className="lead-text">
        {head}
        <InfoTip label={day} text={rest ? `${day}: ${rest}` : `${day}.`} />
      </p>
    </div>
  );
}
