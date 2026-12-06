import type { B640Notification, B640NotificationPage } from './b640NotificationsApi';

export interface InterviewToastView {
  readonly ids: readonly string[];
  readonly after: boolean;
  readonly title: string;
  readonly role: string;
  readonly when: string;
}

const KINDS: ReadonlySet<string> = new Set(['interview_reminder', 'interview_debrief']);

function dayDiff(at: Date, now: Date): number {
  const day = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate());
  return Math.round((day(at).getTime() - day(now).getTime()) / 86_400_000);
}

function whenText(item: B640Notification, after: boolean, now: Date): string {
  const iso = item.eventAt;
  if (!iso || Number.isNaN(Date.parse(iso))) return '';
  const at = new Date(iso);
  const date = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short' }).format(at);
  if (after) return date.replace('.', '');
  const time = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit' }).format(at);
  const diff = dayDiff(at, now);
  const day = diff === 0 ? 'Сегодня' : diff === 1 ? 'Завтра' : date.replace('.', '');
  return `${day}, ${time}`;
}

/** Первое непрочитанное напоминание об интервью: «Скоро интервью» или «Как прошло интервью?». */
export function interviewToast(page: B640NotificationPage, now: Date): InterviewToastView | null {
  const item = [...page.pinned, ...page.items].find(
    (candidate) => KINDS.has(candidate.kind) && candidate.readAt === null,
  );
  if (!item) return null;
  const after = item.kind === 'interview_debrief';
  return {
    ids: [item.id, ...(item.mergedUnreadIds ?? [])],
    after,
    title: after ? 'Как прошло интервью?' : 'Скоро интервью',
    role: [item.role, item.company].filter(Boolean).join(', '),
    when: whenText(item, after, now),
  };
}
