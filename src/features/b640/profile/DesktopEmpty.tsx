import { useRef, type ChangeEvent } from 'react';
import { RESUME_FILE_ACCEPT } from '../../workspace/readResumeFile';
import { Icon, Link, type IconName } from '../kit';
import { buildNodePath } from '../routes';
import { CONSULTANT_PATH } from '../shell/navigation';
import { ReplaceDialog, UploadStatus, useUpload } from './SourcesScreen';

const OTHER_WAYS: readonly { icon: IconName; title: string; to: () => string }[] = [
  { icon: 'brief2', title: 'Импортировать из hh.ru', to: () => buildNodePath('a11') },
  { icon: 'linkedin', title: 'Импортировать из LinkedIn', to: () => buildNodePath('a03') },
  { icon: 'mic', title: 'Расскажу сам', to: () => CONSULTANT_PATH },
];

function OtherWays() {
  return (
    <div className="alts mt4">
      {OTHER_WAYS.map((way) => (
        <Link key={way.title} className="alt" to={way.to()}>
          <Icon name={way.icon} />
          <span>{way.title}</span>
        </Link>
      ))}
    </div>
  );
}

/** Тот же файл можно выбрать ещё раз: поле очищается сразу. */
function chooseFirst(
  event: ChangeEvent<HTMLInputElement>,
  choose: (file: File) => unknown,
): unknown {
  const file = event.target.files?.[0];
  event.target.value = '';
  return file ? choose(file) : undefined;
}

/** «Опыта нет» (макет e01): файл, площадки или разговор. */
export function DesktopEmpty() {
  const input = useRef<HTMLInputElement>(null);
  const { state, choose, run, cancel } = useUpload();
  const busy = state.step === 'checking' || state.step === 'reading';

  return (
    <section className="card" aria-labelledby="mx-empty">
      <h2 id="mx-empty" className="q-title">
        Добавьте опыт, чтобы увидеть, кем вы можете работать
      </h2>
      <p className="money-sub">По опыту покажем подходящие роли, зарплаты и вакансии.</p>
      <div className="drop mt4">
        <button
          type="button"
          className="btn is-primary is-lg"
          disabled={busy}
          onClick={() => input.current?.click()}
        >
          <Icon name="file" />
          Загрузить резюме
        </button>
        <p>PDF или DOCX, до 10 МБ</p>
      </div>
      <UploadStatus state={state} />
      {state.step === 'done' ? (
        <Link className="btn is-quiet" to={buildNodePath('p06')}>
          Проверить записи
        </Link>
      ) : null}
      <OtherWays />
      <input
        ref={input}
        className="vh"
        type="file"
        accept={RESUME_FILE_ACCEPT}
        aria-hidden="true"
        tabIndex={-1}
        onChange={(event) => void chooseFirst(event, choose)}
      />
      <ReplaceDialog
        open={state.step === 'confirm'}
        onCancel={cancel}
        onReplace={() => state.step === 'confirm' && run(state.file)}
      />
    </section>
  );
}
