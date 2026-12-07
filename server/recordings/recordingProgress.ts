import type { DebriefProgressView } from '../domain/interviewDebriefView';
import type { RecordingView } from './recordingView';

type Part = Pick<RecordingView, 'status' | 'segments'>;

/** `declared` — число частей, названное браузером; без него общее известно только после finish. */
export function transcriptionProgress(
  parts: readonly Part[],
  declared: number | null,
): DebriefProgressView {
  const segments = parts.flatMap((part) => part.segments);
  const finished = parts.every((part) => part.status !== 'recording');
  const totalParts = declared ?? (finished ? segments.length : null);
  const doneParts = segments.filter((segment) => segment.status === 'done').length;
  const unsent = finished && totalParts !== null ? Math.max(0, totalParts - segments.length) : 0;
  const failedParts = segments.filter((segment) => segment.status === 'failed').length + unsent;
  const percent = totalParts
    ? Math.min(100, Math.floor(((doneParts + failedParts) / totalParts) * 100))
    : null;
  return { doneParts, failedParts, totalParts, percent };
}

/** Сумма отрезков частей: перерыв между сбоем и «Продолжить» в длительность не входит. */
export function recordedDurationMs(parts: readonly Part[]): number | null {
  const spans = parts
    .filter((part) => part.segments.length > 0)
    .map(({ segments }) => {
      const starts = segments.map((segment) => Date.parse(segment.startedAt));
      const ends = segments.map((segment, index) => starts[index]! + segment.durationMs);
      return Math.max(...ends) - Math.min(...starts);
    });
  return spans.length > 0 ? spans.reduce((sum, span) => sum + span, 0) : null;
}
