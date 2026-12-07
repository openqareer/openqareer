// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { mount, type Mounted } from '../kit/testDom';
import { UploadFileRow, type UploadPhase } from './UploadFileRow';
import type { DebriefRecordingView } from '../../../../server/domain/interviewDebriefView';

let view: Mounted | null = null;
afterEach(() => view?.unmount());

const SENT: UploadPhase = { kind: 'sent', durationMs: 52 * 60_000, recordingId: 'rec' };
const recording = (patch: Partial<DebriefRecordingView> = {}): DebriefRecordingView => ({
  id: 'rec',
  status: 'transcribing',
  source: 'upload',
  startedAt: '2026-12-19T10:00:00Z',
  gaps: 0,
  progress: { doneParts: 4, failedParts: 0, totalParts: 10, percent: 40 },
  ...patch,
});
const render = (phase: UploadPhase, value: DebriefRecordingView | null) => {
  view = mount(
    <UploadFileRow
      file={new File(['x'], 'ladoga.m4a')}
      phase={phase}
      recording={value}
      transcribing
      onPick={() => undefined}
    />,
  );
  return view.container;
};
const bar = (box: Element) => box.querySelector('[role="progressbar"]');

describe('файл сразу после отправки', () => {
  it('процент и полоса — из recording.progress', () => {
    const box = render(SENT, recording());
    expect(box.textContent).toContain('Расшифровываем · 40\u00a0%');
    expect(bar(box)?.getAttribute('aria-valuenow')).toBe('40');
    expect(bar(box)?.getAttribute('aria-label')).toBe('Расшифровка');
  });

  it('хода ещё нет: подпись без полосы, 100 % не рисуем', () => {
    const box = render(SENT, null);
    expect(box.textContent).toContain('Расшифровываем');
    expect(box.textContent).not.toContain('%');
    expect(bar(box)).toBeNull();
  });

  it('в ответе ещё прежняя запись: её процент не показываем', () => {
    const box = render(SENT, recording({ id: 'old' }));
    expect(bar(box)).toBeNull();
  });

  it('идёт отправка: полоса отправки', () => {
    const box = render({ kind: 'sending', percent: 30 }, null);
    expect(box.textContent).toContain('Загружаем · 30\u00a0%');
    expect(bar(box)?.getAttribute('aria-valuenow')).toBe('30');
  });
});
