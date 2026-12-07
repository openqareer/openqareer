// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { mount, type Mounted } from '../kit/testDom';
import { ReopenedFile } from './ReopenedFile';
import type { DebriefRecordingView } from '../../../../server/domain/interviewDebriefView';

let view: Mounted | null = null;
afterEach(() => view?.unmount());

const recording = (patch: Partial<DebriefRecordingView> = {}): DebriefRecordingView => ({
  id: 'rec',
  status: 'transcribing',
  source: 'upload',
  startedAt: '2026-12-19T10:00:00Z',
  gaps: 0,
  file: { name: 'ladoga-interview.m4a', sizeBytes: 38 * 1024 * 1024 },
  durationMs: 52 * 60_000,
  progress: { doneParts: 4, failedParts: 0, totalParts: 10, percent: 40 },
  ...patch,
});
const render = (value: DebriefRecordingView, transcribing = true) => {
  view = mount(
    <ReopenedFile recording={value} transcribing={transcribing} onPick={() => undefined} />,
  );
  return view.container;
};

describe('загрузка, открытая заново', () => {
  it('имя, длительность, размер и процент расшифровки', () => {
    const box = render(recording());
    expect(box.textContent).toContain('ladoga-interview.m4a');
    expect(box.textContent).toContain('52 минуты · 38 МБ'.replace(' МБ', ' МБ'));
    expect(box.textContent).toContain('Другой файл');
    expect(box.textContent).toContain('Расшифровываем · 40 %');
    const bar = box.querySelector('[role="progressbar"]');
    expect(bar?.getAttribute('aria-valuenow')).toBe('40');
    expect(bar?.getAttribute('aria-label')).toBe('Расшифровка');
  });

  it('данных нет: строку не выдумываем', () => {
    const progress = { doneParts: 0, failedParts: 0, totalParts: null, percent: null };
    const box = render(recording({ file: null, durationMs: null, progress }));
    expect(box.querySelector('.row-title')).toBeNull();
    expect(box.querySelector('[role="progressbar"]')).toBeNull();
    expect(box.textContent).toContain('Другой файл');
  });

  it('расшифровка готова: файл без полосы', () => {
    const box = render(recording({ status: 'ready' }), false);
    expect(box.textContent).toContain('ladoga-interview.m4a');
    expect(box.querySelector('[role="progressbar"]')).toBeNull();
    expect(box.textContent).not.toContain('Расшифровываем');
  });
});
