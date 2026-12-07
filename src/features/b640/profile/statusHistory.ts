import type { CandidateStatusHistoryItem } from '../../../../shared/candidateStatus';

export interface StatusHistoryLine {
  readonly id: string;
  readonly title: string;
  readonly period: string;
}

const DAY_MONTH = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long' });

function range(from: Date, to: Date): string {
  const start = DAY_MONTH.format(from);
  const end = DAY_MONTH.format(to);
  if (start === end) return start;
  const sameMonth = from.getMonth() === to.getMonth() && from.getFullYear() === to.getFullYear();
  return sameMonth ? `${from.getDate()}–${end}` : `${start} – ${end}`;
}

/** История приходит от новой смены к старой: прежний статус длился до следующей. */
export function statusHistoryLines(
  history: readonly CandidateStatusHistoryItem[],
): readonly StatusHistoryLine[] {
  return history.map((item, index) => {
    const from = new Date(item.since);
    const next = history[index - 1];
    return {
      id: item.id,
      title: item.title,
      period: next ? range(from, new Date(next.since)) : `с ${DAY_MONTH.format(from)}`,
    };
  });
}
