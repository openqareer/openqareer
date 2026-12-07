import { useCallback, useEffect, useState } from 'react';
import { Button, Icon, Link, StatusLine } from '../kit';
import { useAsync } from '../responses/data/useAsync';
import { buildNodePath } from '../routes';
import { useNarrowScreen } from '../career/useNarrowScreen';
import { useShell } from '../shell/ShellContext';
import { loadDebrief, type DebriefData } from './data/debriefApi';
import { clock, durationText } from './model/debriefModel';
import { NO_CONSENT, RecordConsentLead } from './RecordConsentLead';
import { RecordSteps, SourceHead } from './RecordSteps';
import './states-390.css';
import { useAppRecording, type AppRecording } from './useAppRecording';

function LiveLine({ recording }: { readonly recording: AppRecording }) {
  const narrow = useNarrowScreen();
  if (recording.phase === 'stopped') {
    return (
      <div className="ir-live is-err" role="alert">
        <Icon name="warn" />
        <span className="ir-live-t">
          Запись остановилась{narrow ? ',' : ' ·'} сохранено {durationText(recording.elapsedMs)}
        </span>
        <Button variant={narrow ? 'default' : 'primary'} onClick={() => void recording.resume()}>
          {narrow ? null : <Icon name="mic" />}
          Продолжить запись
        </Button>
        <Button variant={narrow ? 'quiet' : 'default'} onClick={() => void recording.stop()}>
          {narrow ? null : <Icon name="check" />}
          Сохранить
        </Button>
      </div>
    );
  }
  if (recording.phase !== 'recording' && recording.phase !== 'finishing') return null;
  return (
    <div className="ir-live" role="status">
      <span className="ir-dot" aria-hidden="true" />
      <span className="ir-live-t">
        Идёт запись · <span className="num">{clock(recording.elapsedMs)}</span>
      </span>
      <Button
        variant={narrow ? 'default' : 'quiet'}
        disabled={recording.phase === 'finishing'}
        onClick={() => void recording.stop()}
      >
        {narrow ? null : <Icon name="close" />}
        Остановить
      </Button>
    </div>
  );
}

/** Идёт или остановлена: управление в «Во время звонка», здесь только название и причина. */
function RecordTitle({ error }: { readonly error: string | null }) {
  return (
    <section className="lead" aria-labelledby="ia-t">
      <h2 className="lead-title is-long" id="ia-t">
        Запись интервью для разбора
      </h2>
      {error ? <StatusLine state="err" text={error} /> : null}
    </section>
  );
}

function AfterCall({ responseId }: { readonly responseId: string }) {
  return (
    <section className="mod" aria-labelledby="ia-after">
      <h3 className="mod-title" id="ia-after">
        После звонка
      </h3>
      <div className="actions">
        <Link className="btn is-quiet" to={buildNodePath('i04', { responseId })}>
          Что будет в разборе
        </Link>
      </div>
    </section>
  );
}

/** Единственный вход в запись: согласия на любой ширине. Галочки живут здесь. */
function LeadByPhase(props: {
  readonly responseId: string;
  readonly recording: AppRecording;
  readonly idle: boolean;
}) {
  const [consent, setConsent] = useState(NO_CONSENT);
  if (!props.idle) return <RecordTitle error={props.recording.error} />;
  return (
    <RecordConsentLead
      responseId={props.responseId}
      recording={props.recording}
      consent={consent}
      onConsent={setConsent}
    />
  );
}

function RecordBody({ data }: { readonly data: DebriefData }) {
  const responseId = data.response.id;
  const recording = useAppRecording(responseId, data.debrief?.interviewId ?? null);
  const { navigate } = useShell();
  // 390 (макет g24b): до начала записи блока «Во время звонка» нет.
  const narrow = useNarrowScreen();
  const idle = recording.phase === 'ready' || recording.phase === 'starting';
  useEffect(() => {
    if (recording.phase === 'done') navigate(buildNodePath('i04', { responseId }));
  }, [recording.phase, navigate, responseId]);
  if (recording.phase === 'unsupported') {
    return (
      <StatusLine
        state="wait"
        text={
          narrow
            ? 'Запись звонка есть в приложении для macOS 15 и новее.'
            : 'Запись звонка есть в приложении для macOS 15 и новее. Здесь можно загрузить файл записи.'
        }
        action={
          <Link className="row-act" to={buildNodePath('i04c', { responseId })}>
            Загрузить файл
          </Link>
        }
      />
    );
  }
  return (
    <>
      <div className="col">
        <LeadByPhase responseId={responseId} recording={recording} idle={idle} />
      </div>
      <div className="col">
        {narrow && idle ? null : (
          <section className="mod" aria-labelledby="ia-live">
            <div className="eyebrow">Во время звонка</div>
            <h3 className="mod-title" id="ia-live">
              Окно звонка остаётся у вас на экране
            </h3>
            <LiveLine recording={recording} />
          </section>
        )}
        <AfterCall responseId={responseId} />
      </div>
    </>
  );
}

/** «Запись интервью в приложении» (I4b): только в .app, в вебе — путь к загрузке файла. */
export function RecordScreen({ responseId }: { readonly responseId: string }) {
  const load = useCallback((signal: AbortSignal) => loadDebrief(responseId, signal), [responseId]);
  const { state } = useAsync(load, 'Запись не открылась.');
  const data = state.data;
  return (
    <>
      <RecordSteps responseId={data?.response.id ?? responseId} current="source" />
      <div className="page two" data-b640-node="i04b" data-b640-section="interview">
        {data ? <SourceHead data={data} /> : null}
        {data ? <RecordBody data={data} /> : null}
        {state.status === 'error' && !data ? <StatusLine state="err" text={state.error} /> : null}
      </div>
    </>
  );
}
