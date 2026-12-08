import { useId, useState } from 'react';
import { useIsMobile } from '../kit';
import { Dialog } from '../kit/Dialog';
import { ErrorLine, type Load } from './parts';
import { BackupCodes, CodeField, SetupForm, failureText } from './TwoFactorParts';
import {
  disableTwoFactor,
  regenerateBackupCodes,
  startTwoFactorSetup,
  type TwoFactorSetup,
  type TwoFactorStatus,
} from './twoFactorApi';
import './twoFactor.css';

/** Что показывает раздел: подключение (n04d), коды один раз (n04e) или обычное состояние. */
export type TwoFactorView =
  | { readonly kind: 'idle' }
  | { readonly kind: 'setup'; readonly setup: TwoFactorSetup }
  | { readonly kind: 'codes'; readonly codes: readonly string[] };

export interface TwoFactorState {
  readonly load: Load<TwoFactorStatus>;
  readonly view: TwoFactorView;
  readonly setView: (view: TwoFactorView) => void;
}

function Group({ title, children }: { readonly title: string; readonly children: React.ReactNode }) {
  const id = useId();
  return (
    <section className="set-group" aria-labelledby={id}>
      <h3 className="set-h" id={id}>
        {title}
      </h3>
      <ul className="set-list">{children}</ul>
    </section>
  );
}

/** Строка в «Вход» (n04f): выключена — «Включить»; включена — «Отключить» (n04c). */
export function TwoFactorRow({ state }: { readonly state: TwoFactorState }) {
  const { load, view, setView } = state;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isMobile = useIsMobile();
  if (load.state !== 'ready' || view.kind !== 'idle') return null;
  async function start() {
    setBusy(true);
    setError(null);
    try {
      setView({ kind: 'setup', setup: await startTwoFactorSetup() });
    } catch (reason) {
      setError(failureText(reason, 'Подключение не началось'));
    } finally {
      setBusy(false);
    }
  }
  const { enabled, backupCodesLeft } = load.data;
  return (
    <li className="set-row">
      <div className="set-l">
        <span className="set-t">Двухфакторная защита</span>
        <span className="set-v">{enabled ? 'включена' : 'выключена'}</span>
        {enabled && isMobile ? <span className="set-v">{`Резервные коды: осталось ${backupCodesLeft}`}</span> : null}
        {error ? <ErrorLine text={error} /> : null}
      </div>
      {enabled && isMobile ? (
        <div className="scx-acts">
          <CodeButton action="codes" label="Новые коды" state={state} />
          <CodeButton action="disable" label="Отключить" state={state} danger />
        </div>
      ) : enabled ? (
        <CodeButton action="disable" label="Отключить" state={state} />
      ) : (
        <div className="set-r">
          <button className="btn is-sm" type="button" disabled={busy} aria-busy={busy || undefined} onClick={() => void start()}>
            Включить
          </button>
        </div>
      )}
    </li>
  );
}

type CodeAction = 'disable' | 'codes';

interface CodeDialogProps {
  readonly action: CodeAction;
  readonly state: TwoFactorState;
  readonly onClose: () => void;
}

interface DialogActionsProps {
  readonly action: CodeAction;
  /** Нижний лист отключения на телефоне (g36c). */
  readonly sheet: boolean;
  readonly busy: boolean;
  readonly empty: boolean;
  readonly onClose: () => void;
}

function DialogActions({ action, sheet, busy, empty, onClose }: DialogActionsProps) {
  const disabling = action === 'disable';
  const confirmLabel = sheet ? 'Отключить защиту' : disabling ? 'Отключить' : 'Показать новые коды';
  return (
    <div className={sheet ? 'acc-sheet-acts acc-sheet-foot' : 'actions'}>
      <button
        className={disabling ? 'btn is-danger' : 'btn is-primary'}
        type="submit"
        disabled={empty || busy}
        aria-busy={busy || undefined}
      >
        {confirmLabel}
      </button>
      <button className={sheet ? 'cnx-keep' : 'btn'} type="button" onClick={onClose}>
        {disabling ? 'Оставить' : 'Отмена'}
      </button>
    </div>
  );
}

/** n04c: окно отключения; код просим здесь же — без него сервер защиту не снимет. */
function CodeDialog({ action, state, onClose }: CodeDialogProps) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const disabling = action === 'disable';
  // g36c: на телефоне отключение — нижний лист; код сервер требует так же.
  const sheet = useIsMobile() && disabling;
  async function run() {
    setBusy(true);
    setError(null);
    try {
      if (disabling) await disableTwoFactor(code);
      else state.setView({ kind: 'codes', codes: await regenerateBackupCodes(code) });
      onClose();
      if (disabling) state.load.retry();
    } catch (reason) {
      setError(failureText(reason, disabling ? 'Защита не отключилась' : 'Коды не обновились'));
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={disabling ? 'Отключить двухфакторную защиту?' : 'Показать новые коды'}
      className={sheet ? 'acc-sheet is-2fa' : undefined}
    >
      {sheet ? <p className="scx-dl">Для входа останется только пароль.</p> : null}
      <form
        className="c5-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (code.trim() && !busy) void run();
        }}
      >
        <CodeField label="Код из приложения-аутентификатора" value={code} onChange={setCode} />
        {error ? <ErrorLine text={error} /> : null}
        <DialogActions action={action} sheet={sheet} busy={busy} empty={!code.trim()} onClose={onClose} />
      </form>
    </Dialog>
  );
}

/** Кнопка строки, открывающая окно с кодом. */
function CodeButton(props: {
  readonly action: CodeAction;
  readonly label: string;
  readonly state: TwoFactorState;
  readonly danger?: boolean;
}) {
  const { action, label, state, danger } = props;
  const [open, setOpen] = useState(false);
  return (
    <div className="set-r">
      <button className={danger ? 'btn is-sm is-danger' : 'btn is-sm'} type="button" onClick={() => setOpen(true)}>
        {label}
      </button>
      {open ? <CodeDialog action={action} state={state} onClose={() => setOpen(false)} /> : null}
    </div>
  );
}

/** Строка включённой защиты: сколько кодов осталось и новые коды. */
export function BackupCodesRow({ state }: { readonly state: TwoFactorState }) {
  const { load, view } = state;
  // На телефоне коды стоят в строке самой защиты (g36).
  if (useIsMobile()) return null;
  if (load.state !== 'ready' || view.kind !== 'idle' || !load.data.enabled) return null;
  return (
    <li className="set-row">
      <div className="set-l">
        <span className="set-t">Резервные коды</span>
        <span className="set-v">{`осталось: ${load.data.backupCodesLeft}`}</span>
      </div>
      <CodeButton action="codes" label="Новые коды" state={state} />
    </li>
  );
}

/** Отдельная группа под «Вход»: подключение, коды один раз. */
export function TwoFactorPanel({ state }: { readonly state: TwoFactorState }) {
  const { load, view, setView } = state;
  if (view.kind === 'setup') {
    return (
      <Group title="Двухфакторная защита">
        <SetupForm
          setup={view.setup}
          onEnabled={(codes) => {
            setView({ kind: 'codes', codes });
            load.retry();
          }}
          onCancel={() => setView({ kind: 'idle' })}
        />
      </Group>
    );
  }
  if (view.kind === 'codes') {
    return (
      <Group title="Двухфакторная защита · включена">
        <BackupCodes
          codes={view.codes}
          onDone={() => {
            setView({ kind: 'idle' });
            load.retry();
          }}
        />
      </Group>
    );
  }
  return null;
}
