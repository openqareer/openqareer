import { useState, type ReactNode } from 'react';
import type { CandidateConnection } from '../../coach/coachApi';
import { Dialog } from '../kit/Dialog';
import { Icon, type IconName } from '../kit/Icon';
import { buildNodePath } from '../routes';
import { Link } from '../shell/Link';
import { PLATFORM_NAME } from './model';
import { ErrorLine } from './parts';

/** Строка списка подключений на телефоне (g34): значок, название, состояние, шеврон. */
interface IndexRowProps {
  readonly name: string;
  readonly icon: IconName | null;
  readonly status: string;
  /** Состояние-действие («Подключить») набрано акцентом, «вход истёк» — предупреждением. */
  readonly tone?: 'act' | 'warn';
  readonly onOpen?: () => void;
  readonly to?: string;
}

function IndexRow({ name, icon, status, tone, onOpen, to }: IndexRowProps) {
  const body: ReactNode = (
    <>
      <span className="cnx-ic" aria-hidden="true">
        {icon ? <Icon name={icon} /> : name.slice(0, 2)}
      </span>
      <span className="cnx-t">{name}</span>
      <span className={tone ? `cnx-v is-${tone}` : 'cnx-v'}>{status}</span>
      <Icon name="right" />
    </>
  );
  return (
    <li>
      {to ? (
        <Link className="cnx-row" to={to}>
          {body}
        </Link>
      ) : (
        <button className="cnx-row" type="button" onClick={onOpen}>
          {body}
        </button>
      )}
    </li>
  );
}

const PLATFORM_ICON: Readonly<Record<CandidateConnection['platform'], IconName | null>> = {
  hh: null,
  linkedin: 'linkedin',
};

function platformStatus(
  connection: CandidateConnection,
  expired: boolean,
): Pick<IndexRowProps, 'status' | 'tone'> {
  if (expired) return { status: 'вход истёк', tone: 'warn' };
  if (connection.status === 'connected') return { status: 'подключено' };
  if (connection.platform === 'hh' && connection.status === 'disconnected') {
    return { status: 'Подключить', tone: 'act' };
  }
  return { status: connection.status === 'imported' ? 'данные загружены' : 'не подключено' };
}

export interface ConnectionsIndexProps {
  readonly title: string;
  readonly emailVerified: boolean;
  readonly platforms: readonly CandidateConnection[];
  readonly hhExpired: boolean;
  /** Telegram подключён; `null` — канала нет. */
  readonly telegram: boolean | null;
  /** Открыть карточку с действиями; `connectHh` — сразу с окном входа hh.ru. */
  readonly onOpen: (connectHh: boolean) => void;
}

/** g34: «Подключения» на телефоне — короткий список, действия открываются нажатием на строку. */
export function ConnectionsIndex(props: ConnectionsIndexProps) {
  const { title, emailVerified, platforms, hhExpired, telegram, onOpen } = props;
  return (
    <section className="cnx" aria-label={title}>
      <h3 className="cnx-h">{title}</h3>
      <ul className="cnx-list">
        <IndexRow
          name="Почта"
          icon="mail"
          status={emailVerified ? 'подтверждена' : 'не подтверждена'}
          onOpen={() => onOpen(false)}
        />
        {platforms.map((connection) => {
          const expired =
            connection.platform === 'hh' && connection.status === 'connected' && hhExpired;
          const state = platformStatus(connection, expired);
          return (
            <IndexRow
              key={connection.platform}
              name={PLATFORM_NAME[connection.platform]}
              icon={PLATFORM_ICON[connection.platform]}
              {...state}
              onOpen={() => onOpen(state.tone === 'act')}
            />
          );
        })}
        {telegram === null ? null : (
          <IndexRow
            name="Telegram"
            icon="telegram"
            status={telegram ? 'подключён' : 'Подключить'}
            tone={telegram ? undefined : 'act'}
            to={telegram ? undefined : buildNodePath('n02')}
            onOpen={() => onOpen(false)}
          />
        )}
      </ul>
    </section>
  );
}

export interface PhoneActionsProps {
  readonly name: string;
  readonly busy: boolean;
  readonly failed: boolean;
  readonly onDisconnect: () => void;
  readonly onRefresh?: () => void;
  readonly onChange?: () => void;
  /** Вход истёк: вход заново. */
  readonly onConnect?: () => void;
}

interface DisconnectSheetProps {
  readonly name: string;
  readonly open: boolean;
  readonly busy: boolean;
  readonly failed: boolean;
  readonly onConfirm: () => void;
  readonly onClose: () => void;
}

/** g34f: подтверждение отключения нижним листом. */
function DisconnectSheet({ name, open, busy, failed, onConfirm, onClose }: DisconnectSheetProps) {
  return (
    <Dialog open={open} onClose={onClose} title={`Отключить ${name}?`} className="acc-sheet">
      {failed ? <ErrorLine text="Не отключилось" /> : null}
      <div className="acc-sheet-acts">
        <button
          className="btn is-danger"
          type="button"
          disabled={busy}
          aria-busy={busy || undefined}
          onClick={onConfirm}
        >
          Отключить {name}
        </button>
        <button className="cnx-keep" type="button" onClick={onClose}>
          Оставить
        </button>
      </div>
    </Dialog>
  );
}

/** g34c/g34f: действия площадки кнопками в строке, отключение подтверждается нижним листом. */
export function PhoneActions(props: PhoneActionsProps) {
  const { name, busy, failed, onDisconnect, onRefresh, onChange, onConnect } = props;
  const [confirm, setConfirm] = useState(false);
  return (
    <div className="set-r cnx-acts">
      {onConnect ? (
        <button className="cnx-act" type="button" onClick={onConnect}>
          Войти снова
        </button>
      ) : null}
      {onRefresh ? (
        <button className="cnx-act" type="button" onClick={onRefresh}>
          <Icon name="refresh" />
          Обновить сейчас
        </button>
      ) : null}
      {onChange ? (
        <button className="cnx-act" type="button" onClick={onChange}>
          Сменить резюме
        </button>
      ) : null}
      <button
        className="cnx-act is-danger"
        type="button"
        aria-label={`Отключить ${name}`}
        onClick={() => setConfirm(true)}
      >
        Отключить
      </button>
      <DisconnectSheet
        name={name}
        open={confirm}
        busy={busy}
        failed={failed}
        onConfirm={onDisconnect}
        onClose={() => setConfirm(false)}
      />
    </div>
  );
}
