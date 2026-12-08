import { pluralRu } from '../../../../../shared/pluralRu';
import type {
  ProfileActionItem,
  ProfileHistoryItem,
  ProfileTimelinePage,
} from '../../../resume/profileHistoryApi';

export type TimelineEntry = ProfileHistoryItem | ProfileActionItem;

export const isAction = (entry: TimelineEntry): entry is ProfileActionItem => 'entry' in entry;

export interface TimelineDay {
  readonly key: string;
  /** «Сегодня, 1 декабря» или «30 ноября». */
  readonly label: string;
  readonly entries: readonly TimelineEntry[];
}

/** Дни кандидата в порядке сервера (новые первыми). */
export function timelineDays(
  entries: readonly TimelineEntry[],
  timeZone: string,
  now: Date,
): TimelineDay[] {
  const key = new Intl.DateTimeFormat('en-CA', { timeZone });
  const label = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', timeZone });
  const today = key.format(now);
  const days: TimelineDay[] = [];
  for (const entry of entries) {
    const date = new Date(entry.createdAt);
    const dayKey = Number.isNaN(date.getTime()) ? 'unknown' : key.format(date);
    const last = days.at(-1);
    if (last && last.key === dayKey) {
      days[days.length - 1] = { ...last, entries: [...last.entries, entry] };
      continue;
    }
    const name = dayKey === 'unknown' ? 'Дата неизвестна' : label.format(date);
    days.push({
      key: dayKey,
      label: dayKey === today ? `Сегодня, ${name}` : name,
      entries: [entry],
    });
  }
  return days;
}

/** «28 правок · 14 действий». */
export function timelineCounts(counts: ProfileTimelinePage['counts']): string {
  if (!counts) return '';
  return [
    pluralRu(counts.edits, ['правка', 'правки', 'правок']),
    pluralRu(counts.actions, ['действие', 'действия', 'действий']),
  ].join(' · ');
}
