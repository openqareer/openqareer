import type { DebriefRecordingView } from '../../../../server/domain/interviewDebriefView';
import { FilePick } from './FilePick';
import { MeterFill } from './MeterFill';
import { durationText, fileSize } from './model/debriefModel';

export type UploadPhase =
  | { readonly kind: 'idle' }
  | { readonly kind: 'sending'; readonly percent: number }
  | { readonly kind: 'sent'; readonly durationMs: number; readonly recordingId: string }
  | { readonly kind: 'failed'; readonly error: string };

/** Ход этой записи с сервера; прежняя запись и деление голосов — без процента. */
function serverPercent(recording: DebriefRecordingView | null, recordingId: string): number | null {
  if (!recording || recording.id !== recordingId || recording.status === 'ready') return null;
  return recording.progress?.percent ?? null;
}

function Progress(props: { readonly percent: number | null; readonly sending: boolean }) {
  const { percent, sending } = props;
  const word = sending ? 'Загружаем' : 'Расшифровываем';
  return (
    <div className="ir-prog">
      {percent === null ? null : (
        <span
          className="meter"
          role="progressbar"
          aria-label={sending ? 'Загрузка' : 'Расшифровка'}
          aria-valuenow={percent}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <MeterFill percent={percent} />
        </span>
      )}
      <span className="num">{percent === null ? word : `${word} · ${percent}\u00a0%`}</span>
    </div>
  );
}

/** Выбранный сейчас файл: отправка, затем расшифровка по данным сервера. */
export function UploadFileRow(props: {
  readonly file: File;
  readonly phase: UploadPhase;
  readonly recording: DebriefRecordingView | null;
  /** Загруженный файл ещё расшифровывается. */
  readonly transcribing: boolean;
  readonly onPick: (file: File) => void;
}) {
  const { phase } = props;
  const sending = phase.kind === 'sending';
  const size = [
    phase.kind === 'sent' ? durationText(phase.durationMs) : null,
    fileSize(props.file.size),
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <div className="ir-file">
      <div className="row-title">{props.file.name}</div>
      <div className="row-sub">
        {size} · {sending ? null : <FilePick label="Другой файл" quiet onPick={props.onPick} />}
      </div>
      {phase.kind === 'sending' ? <Progress percent={phase.percent} sending /> : null}
      {phase.kind === 'sent' && props.transcribing ? (
        <Progress percent={serverPercent(props.recording, phase.recordingId)} sending={false} />
      ) : null}
    </div>
  );
}
