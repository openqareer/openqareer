import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { eraseAtsForms } from '../apply/ats/atsDesktop';
import { ActionDock, useIsMobile } from '../kit';
import { Dialog } from '../kit/Dialog';
import { Icon } from '../kit/Icon';
import { useScreenChrome, useShell } from '../shell/ShellContext';
import { requestAccountDeletion, type AccountDeletion } from './accountDeletionApi';
import { ErrorLine } from './parts';

/** «19 декабря» — день, когда данные сотрутся. */
function deadline(purgeAfter: string): string {
  return new Date(purgeAfter).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
}

/** B810: после запроса вход закрыт, поэтому вернуть аккаунт можно только письмом. */
const RESTORE_ADDRESS = 'privacy@openqareer.com';

interface AskProps {
  readonly open: boolean;
  readonly busy: boolean;
  readonly failed: boolean;
  readonly onDelete: () => void;
  readonly onClose: () => void;
  /** Автоотклики и публикации выключены: останавливать нечего. */
  readonly idle: boolean;
}

/** n05b: что будет после удаления и как его отменить; на телефоне — лист g37b. */
function DeleteDialog({ open, busy, failed, onDelete, onClose, idle }: AskProps) {
  const mobile = useIsMobile();
  return (
    <Dialog open={open} title="Удалить аккаунт?" className={mobile ? 'acc-sheet dlx-sheet' : undefined} onClose={onClose}>
      <ul className="c5-list">
        <li>Профиль, отклики и дневник сотрутся через 30 дней.</li>
        {mobile && idle ? null : <li>Автоотклики и публикации по расписанию остановятся сразу.</li>}
        <li>Вход закроется сразу, на всех устройствах.</li>
        <li>Вернуть аккаунт до конца срока: {RESTORE_ADDRESS}.</li>
      </ul>
      {failed ? <ErrorLine text="Аккаунт не удалён" /> : null}
      <div className={mobile ? 'acc-sheet-acts' : 'actions'}>
        <button
          className="btn is-danger"
          type="button"
          disabled={busy}
          aria-busy={busy || undefined}
          onClick={onDelete}
        >
          <Icon name="trash" />
          Удалить аккаунт
        </button>
        <button className={mobile ? 'cnx-keep' : 'btn'} type="button" onClick={onClose}>
          Оставить
        </button>
      </div>
    </Dialog>
  );
}

/** Состояние удаления: запрос, ожидание и ошибка на месте. */
function useAccountDeletion(initial: AccountDeletion | null) {
  const [deletion, setDeletion] = useState(initial);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function act(action: () => Promise<AccountDeletion | null>) {
    setBusy(true);
    setFailed(false);
    try {
      setDeletion(await action());
      setAsking(false);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return {
    deletion,
    asking,
    busy,
    failed,
    ask: () => {
      setFailed(false);
      setAsking(true);
    },
    close: () => setAsking(false),
    remove: () =>
      void act(async () => {
        const requested = await requestAccountDeletion();
        // Сбой стирания запрос не отменяет: при выходе приложение сотрёт формы ещё раз.
        await eraseAtsForms().catch(() => null);
        return requested;
      }),
  };
}

/** Сессии уже закрыты сервером; кнопка возвращает на экран входа. */
function SignedOutRow({ onExit }: { readonly onExit: () => void }) {
  return (
    <button className="btn is-sm" type="button" onClick={onExit}>
      Выйти
    </button>
  );
}

function DeletionText({ deletion, heading = false }: { readonly deletion: AccountDeletion | null; readonly heading?: boolean }) {
  const Title = heading ? 'h3' : 'span';
  return (
    <>
      <Title className="set-t">
        {deletion ? `Аккаунт удалится ${deadline(deletion.purgeAfter)}` : 'Удаление аккаунта'}
      </Title>
      <span className="set-v">
        {deletion ? `Вход закрыт. Вернуть: ${RESTORE_ADDRESS}` : 'Данные сотрутся через 30 дней'}
      </span>
    </>
  );
}

/** «Выйти» над навигацией. Полоса стоит вне списка: в строке списка залитой кнопки не бывает. */
function ExitDock({ onExit }: { readonly onExit: () => void }) {
  const anchor = useRef<HTMLSpanElement>(null);
  const [host, setHost] = useState<Element | null>(null);
  useLayoutEffect(() => setHost(anchor.current?.closest('.page') ?? null), []);
  const dock = (
    <ActionDock
      primary={
        <button className="btn is-primary is-block" type="button" onClick={onExit}>
          <Icon name="out" />
          Выйти
        </button>
      }
    />
  );
  return (
    <>
      <span ref={anchor} hidden />
      {host ? createPortal(dock, host) : null}
    </>
  );
}

/** g37d: на телефоне запрошенное удаление занимает весь экран, «Выйти» — над навигацией. */
function GoneScreen({ deletion, onExit }: { readonly deletion: AccountDeletion; readonly onExit: () => void }) {
  useScreenChrome({ title: 'Аккаунт' });
  return (
    <li className="dlx-gone">
      <div className="set-row">
        <div className="set-l">
          <DeletionText deletion={deletion} heading />
        </div>
      </div>
      <ExitDock onExit={onExit} />
    </li>
  );
}

/**
 * Строка «Удаление аккаунта» в «Ваших данных» (B689): удаление запрашивается после окна n05b,
 * данные стираются через 30 дней. B810: вход закрывается сразу, в строке — срок и «Выйти».
 */
export function AccountDeletionRow({ initial, idle }: { readonly initial: AccountDeletion | null; readonly idle: boolean }) {
  const state = useAccountDeletion(initial);
  const { signOut } = useShell();
  const mobile = useIsMobile();
  const { deletion } = state;
  // Выход при уже закрытой сессии может ответить ошибкой: тогда перечитываем страницу.
  const exit = () => void signOut().catch(() => window.location.reload());
  if (mobile && deletion) return <GoneScreen deletion={deletion} onExit={exit} />;
  return (
    <li className="set-row">
      <div className="set-l">
        <DeletionText deletion={deletion} />
        {state.failed && !state.asking ? <ErrorLine text="Не получилось" /> : null}
      </div>
      <div className="set-r">
        {deletion ? (
          <SignedOutRow onExit={exit} />
        ) : (
          <button className="btn is-line is-danger" type="button" onClick={state.ask}>
            Удалить аккаунт
          </button>
        )}
      </div>
      <DeleteDialog
        open={state.asking}
        busy={state.busy}
        failed={state.failed}
        idle={idle}
        onDelete={state.remove}
        onClose={state.close}
      />
    </li>
  );
}
