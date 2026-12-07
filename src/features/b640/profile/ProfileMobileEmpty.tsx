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

/** «Опыта нет» (макет G8, e01): файл, площадки или разговор; «Загрузить резюме» над меню. */
export function ProfileMobileEmpty() {
  const input = useRef<HTMLInputElement>(null);
  const { state, choose, run, cancel } = useUpload();
  const busy = state.step === 'checking' || state.step === 'reading';
  const pick = () => input.current?.click();

  function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) void choose(file);
  }

  return (
    <section className="pf-m-card pf-m-empty" aria-labelledby="pf-empty">
      <h2 id="pf-empty">Добавьте опыт, чтобы увидеть, кем вы можете работать</h2>
      <p>По опыту покажем подходящие роли, зарплаты и вакансии.</p>
      <button type="button" className="pf-m-drop" disabled={busy} onClick={pick}>
        PDF или DOCX, до 10 МБ
      </button>
      <UploadStatus state={state} />
      {state.step === 'done' ? (
        <Link className="pf-m-link" to={buildNodePath('p06')}>
          Проверить записи
        </Link>
      ) : null}
      {OTHER_WAYS.map((way) => (
        <Link key={way.title} className="pf-m-way" to={way.to()}>
          <Icon name={way.icon} />
          {way.title}
        </Link>
      ))}
      <input
        ref={input}
        className="vh"
        type="file"
        accept={RESUME_FILE_ACCEPT}
        aria-hidden="true"
        tabIndex={-1}
        onChange={onFile}
      />
      <button type="button" className="btn is-primary pf-m-pin" disabled={busy} onClick={pick}>
        <Icon name="file" />
        Загрузить резюме
      </button>
      <ReplaceDialog
        open={state.step === 'confirm'}
        onCancel={cancel}
        onReplace={() => state.step === 'confirm' && run(state.file)}
      />
    </section>
  );
}
