import { useState } from 'react';
import type { HhLoginView } from '../../connections/HhConnectModal';
import { Dialog } from '../kit/Dialog';
import { Icon } from '../kit/Icon';
import { ErrorLine } from './parts';

const BLOCKED_TEXT =
  'hh.ru не открывается из вашей сети. Смените сеть или загрузите PDF-резюме.';
const WEB_TEXT =
  'Войдите в hh.ru в отдельном окне. Веб-версия не может прочитать страницу и не обновит резюме.';

/** Что человеку нужно знать, чтобы действовать: сеть, ход входа, ошибка. */
function Notices({ view }: { readonly view: HhLoginView }) {
  const { status, step } = view;
  return (
    <>
      {view.blocked && step === 'idle' ? <ErrorLine text={BLOCKED_TEXT} /> : null}
      {status ? (
        <p className={status.stuck ? 'hhx-note' : 'vh'} role="status">
          {status.text}
        </p>
      ) : null}
      {!view.isDesktop && step !== 'idle' ? (
        <p className="hhx-note" role="status">
          {WEB_TEXT}
        </p>
      ) : null}
      {view.error ? <ErrorLine text={view.error} /> : null}
    </>
  );
}

function ResumeChoice({ view }: { readonly view: HhLoginView }) {
  if (!view.choice?.length) return null;
  return (
    <div className="hhx-choice">
      <label htmlFor="hhx-resume">{view.choiceLabel}</label>
      <select
        id="hhx-resume"
        value={view.selectedResumeId}
        disabled={view.importing}
        onChange={(event) => view.onSelect(event.target.value)}
      >
        {view.choice.map((item) => (
          <option key={item.id} value={item.id}>
            {item.title}
          </option>
        ))}
      </select>
      <button className="btn is-primary" type="button" disabled={view.importing} onClick={view.onImport}>
        {view.choiceAction}
      </button>
    </div>
  );
}

/** «Открыть окно» до входа, «Показать окно» во время входа и «Отмена». */
function SheetActions({ view }: { readonly view: HhLoginView }) {
  const [lost, setLost] = useState(false);
  const show = async () => setLost(!(await view.onShow().catch(() => false)));
  const waiting = view.step !== 'idle' && !view.choice?.length;
  return (
    <>
      {view.step === 'idle' ? (
        <button className="btn is-primary hhx-open" type="button" onClick={view.onStart}>
          <Icon name="out" />
          {view.error ? 'Подключить снова' : 'Открыть окно входа в hh.ru'}
        </button>
      ) : null}
      {lost ? <ErrorLine text="Окно входа не найдено. Нажмите «Отмена» и подключитесь снова." /> : null}
      <div className="hhx-acts">
        <button className="hhx-quiet" type="button" onClick={view.onClose}>
          Отмена
        </button>
        {waiting ? (
          <button className="hhx-quiet" type="button" onClick={() => void show()}>
            Показать окно
          </button>
        ) : null}
      </div>
    </>
  );
}

/** g34b «Вход в hh.ru»: нижний лист на телефоне; вход идёт на странице самой hh.ru. */
export function HhLoginSheet({ view }: { readonly view: HhLoginView }) {
  return (
    <Dialog open={view.isOpen} onClose={view.onClose} title="Вход в hh.ru" className="acc-sheet hhx-sheet">
      <p className="hhx-addr">
        <Icon name="lock" />
        hh.ru/account/login
      </p>
      {view.choice?.length ? null : (
        <div className="hhx-lines" aria-hidden="true">
          <i />
          <i />
          <i />
        </div>
      )}
      <Notices view={view} />
      <ResumeChoice view={view} />
      <SheetActions view={view} />
    </Dialog>
  );
}
