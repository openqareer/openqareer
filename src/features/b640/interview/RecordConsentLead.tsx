import { useState } from 'react';
import { Button, Icon, Link, StatusLine } from '../kit';
import { buildNodePath } from '../routes';
import { useNarrowScreen } from '../career/useNarrowScreen';
import type { AppRecording } from './useAppRecording';

export interface RecordConsent {
  readonly record: boolean;
  readonly warned: boolean;
}

/** Макет g24b: «Записать…» отмечено сразу, предупреждение кандидат отмечает сам. */
export const NO_CONSENT: RecordConsent = { record: true, warned: false };

const PHRASE = 'Я записываю разговор для себя, чтобы потом разобрать ответы';

function ConsentBoxes(props: {
  readonly consent: RecordConsent;
  readonly onConsent: (next: RecordConsent) => void;
}) {
  const options = [
    { key: 'record', label: 'Записать интервью для разбора' },
    { key: 'warned', label: 'Собеседник предупреждён' },
  ] as const;
  return (
    <fieldset className="ir-optin">
      <legend className="vh">Запись интервью</legend>
      {options.map((option) => (
        <label key={option.key}>
          <input
            type="checkbox"
            checked={props.consent[option.key]}
            onChange={(event) =>
              props.onConsent({ ...props.consent, [option.key]: event.target.checked })
            }
          />
          <span>{option.label}</span>
        </label>
      ))}
    </fieldset>
  );
}

function CopyPhrase() {
  const [copied, setCopied] = useState<boolean | null>(null);
  async function copy() {
    try {
      await navigator.clipboard.writeText(PHRASE);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }
  return (
    <>
      <Button variant="quiet" onClick={() => void copy()}>
        <Icon name="copy" />
        Скопировать фразу
      </Button>
      {copied === null ? null : (
        <StatusLine
          state={copied ? 'ok' : 'err'}
          text={copied ? 'Фраза скопирована' : 'Не удалось скопировать'}
        />
      )}
    </>
  );
}

/** Запись в приложении (макет g24b): согласия, фраза собеседнику, загрузка файла. */
export function RecordConsentLead(props: {
  readonly responseId: string;
  readonly recording: AppRecording;
  readonly consent: RecordConsent;
  readonly onConsent: (next: RecordConsent) => void;
}) {
  const [asked, setAsked] = useState(false);
  const narrow = useNarrowScreen();
  const { recording, consent } = props;
  const agreed = consent.record && consent.warned;
  function start() {
    setAsked(true);
    if (agreed) void recording.start();
  }
  return (
    <section className="lead ir-consent" aria-labelledby="ia-t">
      <h2 className={narrow ? 'vh' : 'lead-title is-long'} id="ia-t">
        Запись интервью для разбора
      </h2>
      <ConsentBoxes consent={consent} onConsent={props.onConsent} />
      <blockquote className="ir-phrase">
        <Icon name="chat" />
        <p>«{PHRASE}»</p>
      </blockquote>
      {recording.error ? <StatusLine state="err" text={recording.error} /> : null}
      {asked && !agreed ? (
        <StatusLine state="err" text="Отметьте обе галочки, чтобы начать запись." />
      ) : null}
      <div className="actions">
        <Button variant="primary" disabled={recording.phase === 'starting'} onClick={start}>
          Начать запись
        </Button>
        <CopyPhrase />
        <Link className="btn is-quiet" to={buildNodePath('i04c', { responseId: props.responseId })}>
          Загрузить файл
        </Link>
      </div>
    </section>
  );
}
