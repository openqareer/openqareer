import { useId, useState } from 'react';
import {
  getPendingAccountEmailChange,
  type PendingAccountEmailChange,
} from '../../account/accountEmailChangeApi';
import type { AccountSnapshot } from '../../coach/cabinetTypes';
import { getAccount, revokeAccountSession, revokeOtherSessions } from '../../coach/coachApi';
import { useIsMobile } from '../kit';
import { Icon } from '../kit/Icon';
import { ResultLine } from '../kit/ResultLine';
import type { B640Node } from '../routes';
import { useShell } from '../shell/ShellContext';
import { deviceLine, deviceName, devicesTitle, emailConfirmed, withIp, type AccountSession } from './model';
import { ErrorLine, SettingsPage, useLoad, type Load, SectionError } from './parts';
import { PhoneBanner } from './states';
import { EmailCodeForm, EmailForm, NameForm, PasswordForm } from './securityForms';
import { PasskeyForm, PasskeyRow, usePasskeys, type PasskeyState } from './PasskeySection';
import { getTwoFactorStatus } from './twoFactorApi';
import { BackupCodesRow, TwoFactorPanel, TwoFactorRow, type TwoFactorState, type TwoFactorView } from './TwoFactorSection';

interface Security {
  readonly account: AccountSnapshot;
  /** Новая почта ждёт кода из письма. */
  readonly pendingEmail: PendingAccountEmailChange | null;
}

async function loadSecurity(): Promise<Security> {
  const [account, pendingEmail] = await Promise.all([
    getAccount(),
    getPendingAccountEmailChange().catch(() => null),
  ]);
  return { account, pendingEmail };
}

type Editing = 'email' | 'name' | 'password' | null;

interface RowProps {
  readonly title: string;
  readonly value?: string | null;
  readonly action?: string;
  readonly onAction?: () => void;
  readonly className?: string;
}

function Row({ title, value, action, onAction, className }: RowProps) {
  return (
    <li className={className ? `set-row ${className}` : 'set-row'}>
      <div className="set-l">
        <span className="set-t">{title}</span>
        {value ? <span className="set-v">{value}</span> : null}
      </div>
      {action ? (
        <div className="set-r">
          <button className="btn is-sm" type="button" onClick={onAction}>
            {action}
          </button>
        </div>
      ) : null}
    </li>
  );
}

function Group({ title, children }: { readonly title: React.ReactNode; readonly children: React.ReactNode }) {
  const id = useId();
  return (
    <section className="set-group" aria-labelledby={id}>
      <h2 className="set-h" id={id}>
        {title}
      </h2>
      <ul className="set-list">{children}</ul>
    </section>
  );
}

interface SectionProps {
  readonly data: Security;
  readonly load: Load<Security>;
}

function emailLine(email: string | null, verified: boolean, pending: PendingAccountEmailChange | null) {
  if (pending) return `${email ?? ''} · ждёт кода: ${pending.email}`.replace(/^ · /u, '');
  return [email, verified ? 'подтверждена' : 'не подтверждена'].filter(Boolean).join(' · ');
}

/** «Почта и имя»: правка на месте строки. */
function Identity({ data, load }: SectionProps) {
  const { session } = useShell();
  const { account, pendingEmail } = data;
  const [editing, setEditing] = useState<Editing>(pendingEmail ? 'email' : null);
  const [saved, setSaved] = useState<string | null>(null);
  const done = (text: string) => {
    setEditing(null);
    setSaved(text);
    load.retry();
  };
  const close = () => setEditing(null);
  return (
    <Group title="Почта и имя">
      <Row
        title="Почта для входа"
        value={emailLine(account.email, emailConfirmed(session), pendingEmail)}
        action={editing === 'email' ? undefined : 'Изменить'}
        onAction={() => setEditing('email')}
      />
      {editing === 'email' && !pendingEmail ? (
        <EmailForm onCancel={close} onDone={({ pending }) => (pending ? load.retry() : done('Почта изменена'))} />
      ) : null}
      {editing === 'email' && pendingEmail ? (
        <EmailCodeForm email={pendingEmail.email} onCancel={close} onDone={() => done('Почта изменена')} />
      ) : null}
      <Row
        title="Имя"
        value={account.displayName}
        action={editing === 'name' ? undefined : 'Изменить'}
        onAction={() => setEditing('name')}
      />
      {editing === 'name' ? (
        <NameForm
          name={account.displayName ?? ''}
          onCancel={close}
          onDone={(next) => {
            load.replace({ ...data, account: next });
            setEditing(null);
            setSaved('Имя сохранено');
          }}
        />
      ) : null}
      {saved ? (
        <li className="set-foot">
          <ResultLine text={saved} />
        </li>
      ) : null}
    </Group>
  );
}

/** «Вход»: смена пароля на месте (макет N4b) и строка двухфакторной защиты (B401). */
interface SignInProps {
  readonly onChanged: () => void;
  readonly twoFactor: TwoFactorState;
  readonly passkeys: PasskeyState;
  /** Название этого устройства из списка сеансов: по нему видно, есть ли здесь ключ. */
  readonly deviceLabel: string | null;
}

function SignIn({ onChanged, twoFactor, passkeys, deviceLabel }: SignInProps) {
  const needsCode = twoFactor.load.state === 'ready' && twoFactor.load.data.enabled;
  const isMobile = useIsMobile();
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const hadPasskeys = passkeys.load.state === 'ready' && passkeys.load.data.length > 0;
  const changed = () => {
    setOpen(false);
    setSaved(
      hadPasskeys ? 'Пароль изменён. Ключи входа удалены — добавьте Touch ID заново' : 'Пароль изменён',
    );
    // Смена пароля завершает остальные сеансы и удаляет ключи входа: оба списка перечитываются.
    onChanged();
    if (hadPasskeys) passkeys.load.retry();
  };
  const form = open ? <PasswordForm needsCode={needsCode} onCancel={() => setOpen(false)} onDone={changed} /> : null;
  // g36b: на телефоне форма раскрывается под «Паролем», остальные строки остаются на месте.
  const alone = open && !isMobile;
  return (
    <Group title={alone ? 'Сменить пароль' : 'Вход'}>
      {alone ? (
        form
      ) : (
        <>
          <Row
            title="Пароль"
            className={open ? 'scx-pw' : undefined}
            action={open ? undefined : 'Сменить пароль'}
            onAction={() => setOpen(true)}
          />
          {form}
          <TwoFactorRow state={twoFactor} />
          <BackupCodesRow state={twoFactor} />
          <PasskeyRow state={passkeys} currentLabel={deviceLabel} />
          <PasskeyForm state={passkeys} needsCode={needsCode} />
        </>
      )}
      {saved && !open ? (
        <li className="set-foot">
          {isMobile ? <PhoneBanner tone="ok" text={saved} /> : <ResultLine text={saved} />}
        </li>
      ) : null}
    </Group>
  );
}

/** Завершение сеансов: одного устройства и всех остальных. */
function useRevoke(load: Load<Security>) {
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  async function run(id: string, action: () => Promise<unknown>) {
    setBusy(id);
    setFailed(false);
    try {
      await action();
      load.retry();
    } catch {
      setFailed(true);
    } finally {
      setBusy(null);
    }
  }
  return {
    busy,
    failed,
    revoke: (session: AccountSession) => void run(session.id, () => revokeAccountSession(session.id)),
    revokeOthers: () => void run('others', revokeOtherSessions),
  };
}

/** g36: «Устройства» и число справа; точка остаётся в тексте для экранного чтеца. */
function PhoneDevicesTitle({ count }: { readonly count: number }) {
  return (
    <>
      Устройства<span className="vh"> · </span>
      <span className="scx-n">{count}</span>
    </>
  );
}

interface DeviceRowProps {
  readonly session: AccountSession;
  readonly busy: boolean;
  readonly onRevoke: () => void;
}

function DeviceRow({ session, busy, onRevoke }: DeviceRowProps) {
  const isMobile = useIsMobile();
  return (
    <li className="set-row">
      <div className="set-l">
        <span className="set-t">{deviceName(session)}</span>
        <span className="set-v is-session">{isMobile && session.current ? withIp(session, 'сейчас · этот сеанс') : deviceLine(session)}</span>
      </div>
      {session.current ? null : (
        <div className="set-r">
          <button
            className={isMobile ? 'btn is-sm is-danger' : 'btn is-sm is-quiet is-danger'}
            type="button"
            aria-label={`Завершить сеанс: ${deviceName(session).toLowerCase()}, ${deviceLine(session)}`}
            disabled={busy}
            onClick={onRevoke}
          >
            Завершить
          </button>
        </div>
      )}
    </li>
  );
}

function Devices({ data, load }: SectionProps) {
  const { sessions } = data.account;
  const { busy, failed, revoke, revokeOthers } = useRevoke(load);
  const isMobile = useIsMobile();
  const others = sessions.filter((session) => !session.current);
  return (
    <Group title={isMobile ? <PhoneDevicesTitle count={sessions.length} /> : devicesTitle(sessions.length)}>
      {sessions.map((session) => (
        <DeviceRow key={session.id} session={session} busy={busy !== null} onRevoke={() => revoke(session)} />
      ))}
      {failed ? (
        <li className="set-foot">
          <ErrorLine text="Сеанс не завершился" />
        </li>
      ) : null}
      {others.length > 0 ? (
        <li className="set-foot">
          <button className="btn is-sm" type="button" disabled={busy !== null} onClick={revokeOthers}>
            Выйти на других устройствах
          </button>
        </li>
      ) : null}
      {isMobile ? <SignOutRows rowClass="set-foot" icon /> : null}
    </Group>
  );
}

function SignOutRows({ rowClass, icon = false }: { readonly rowClass: string; readonly icon?: boolean }) {
  const { signOut } = useShell();
  const [failed, setFailed] = useState(false);
  return (
    <>
      <li className={rowClass}>
        <button className="set-rowbtn" type="button" onClick={() => void signOut().catch(() => setFailed(true))}>
          {icon ? <Icon name="out" /> : null}
          Выйти из аккаунта
        </button>
      </li>
      {failed ? (
        <li className="set-foot">
          <ErrorLine text="Выйти не получилось" />
        </li>
      ) : null}
    </>
  );
}

/** На телефоне выход стоит в карточке «Устройства» (g36). */
function SignOut() {
  if (useIsMobile()) return null;
  return (
    <section className="set-group" aria-label="Выход">
      <ul className="set-list">
        <SignOutRows rowClass="set-row" />
      </ul>
    </section>
  );
}

/** n04 «Вход и безопасность»: почта, имя, пароль, двухфакторная защита, устройства, выход. */
function useTwoFactor(): TwoFactorState {
  const load = useLoad(getTwoFactorStatus);
  const [view, setView] = useState<TwoFactorView>({ kind: 'idle' });
  return { load, view, setView };
}

export function SecurityScreen({ node }: { readonly node: B640Node }) {
  const load = useLoad(loadSecurity);
  const twoFactor = useTwoFactor();
  const passkeys = usePasskeys();
  return (
    <SettingsPage node={node} heading="Вход и безопасность" busy={load.state === 'loading'}>
      {load.state === 'error' ? <SectionError text="Раздел не загрузился" onRetry={load.retry} /> : null}
      {load.state === 'ready' ? (
        <>
          <Identity data={load.data} load={load} />
          <SignIn
            onChanged={load.retry}
            twoFactor={twoFactor}
            passkeys={passkeys}
            deviceLabel={load.data.account.sessions.find((session) => session.current)?.deviceLabel ?? null}
          />
          <TwoFactorPanel state={twoFactor} />
          <Devices data={load.data} load={load} />
          <SignOut />
        </>
      ) : null}
    </SettingsPage>
  );
}
