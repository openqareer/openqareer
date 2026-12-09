import { Fragment, useCallback, useEffect, useState } from 'react';
import type {
  ApplicationChat,
  ApplicationChatView,
  ChatMessage,
} from '../../../../shared/applicationChat';
import { hhVacancyIdFromUrl } from '../../../../shared/hhCandidateSession';
import type { ApplicationView } from '../../applications/applicationsApi';
import { getApplicationChat, markApplicationChatSeen } from '../apply/data/applicationChatApi';
import { Button, Link } from '../kit';
import { buildNodePath } from '../routes';
import { wasSent } from './model/sentState';

/** Переписка есть у отправленного отклика на площадку, чаты которой приложение читает. */
export function hasChatBlock(application: ApplicationView): boolean {
  return Boolean(hhVacancyIdFromUrl(application.vacancy?.url)) && wasSent(application);
}

type Load =
  | { readonly status: 'loading' }
  | { readonly status: 'error' }
  | { readonly status: 'ready'; readonly view: ApplicationChatView };

/** Загрузка переписки; `stamp` меняется, когда приложение прочитало чат заново. */
function useChat(applicationId: string, stamp: string) {
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    getApplicationChat(applicationId, controller.signal)
      .then((view) => {
        if (!controller.signal.aborted) setLoad({ status: 'ready', view });
      })
      .catch(() => {
        // Прочитанный диалог не исчезает из-за сбоя повторной загрузки.
        if (!controller.signal.aborted) {
          setLoad((current) => (current.status === 'ready' ? current : { status: 'error' }));
        }
      });
    return () => controller.abort();
  }, [applicationId, stamp, attempt]);
  const retry = useCallback(() => {
    setLoad({ status: 'loading' });
    setAttempt((value) => value + 1);
  }, []);
  return { load, retry };
}

const DAY = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long' });
const TIME = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit' });

/** Диалог: дата и время стоят перед первой репликой каждого дня. */
function Dialog({ messages }: { readonly messages: readonly ChatMessage[] }) {
  let day = '';
  return (
    <div className="ch-list">
      {messages.map((message, index) => {
        const at = new Date(message.sentAt);
        const label = DAY.format(at);
        const first = label !== day;
        day = label;
        const mine = message.from === 'candidate';
        return (
          <Fragment key={`${message.sentAt}-${index}`}>
            {first ? <span className="ch-day">{`${label}, ${TIME.format(at)}`}</span> : null}
            <div className={mine ? 'ch-msg is-mine' : 'ch-msg'}>
              <span className="vh">{mine ? 'Вы:' : 'Работодатель:'}</span>
              <p>{message.text}</p>
            </div>
          </Fragment>
        );
      })}
    </div>
  );
}

function Conversation({ chat }: { readonly chat: ApplicationChat | null }) {
  if (!chat || (chat.messages.length === 0 && !chat.closed && !chat.unread)) {
    return <p>Сообщений пока нет.</p>;
  }
  return (
    <>
      {chat.messages.length > 0 ? <Dialog messages={chat.messages} /> : null}
      {chat.unread ? (
        <p>Пока вы не открыли сообщение, работодатель не видит, что оно прочитано.</p>
      ) : null}
      {chat.closed ? <p className="ch-closed">Работодатель закрыл переписку.</p> : null}
    </>
  );
}

function Content({ load, retry }: { readonly load: Load; readonly retry: () => void }) {
  if (load.status === 'loading') return null;
  if (load.status === 'error') {
    return (
      <>
        <p role="alert">Переписка не загрузилась.</p>
        <Button onClick={retry}>Повторить</Button>
      </>
    );
  }
  const { connected, chat } = load.view;
  if (!connected) {
    return (
      <>
        <p>Подключите площадку этой вакансии, чтобы читать и отвечать здесь.</p>
        <Link className="btn is-primary" to={buildNodePath('n03')}>
          Подключить
        </Link>
      </>
    );
  }
  return <Conversation chat={chat} />;
}

export interface ChatBlockProps {
  readonly applicationId: string;
  readonly titleId: string;
  readonly stamp: string;
  readonly onSeen: (applicationId: string) => void;
  /** Есть ли в переписке своя главная кнопка. */
  readonly onLead?: (leads: boolean) => void;
}

/** B795: переписка с работодателем внутри раскрытого отклика. */
export function ChatBlock({ applicationId, titleId, stamp, onSeen, onLead }: ChatBlockProps) {
  const { load, retry } = useChat(applicationId, stamp);
  const shown = load.status === 'ready' ? load.view.chat : null;
  const unseen = shown && !shown.unread ? shown.messages.at(-1) : undefined;
  const unseenAt = unseen?.from === 'employer' ? unseen.sentAt : null;
  const leads = load.status === 'ready' && !load.view.connected;
  useEffect(() => {
    onLead?.(leads);
  }, [leads, onLead]);
  useEffect(() => {
    if (!unseenAt) return;
    markApplicationChatSeen(applicationId)
      .then(() => onSeen(applicationId))
      .catch(() => undefined);
  }, [applicationId, unseenAt, onSeen]);
  return (
    <section className="ch" aria-labelledby={`${titleId}-chat`}>
      <h4 id={`${titleId}-chat`}>Переписка</h4>
      <Content load={load} retry={retry} />
    </section>
  );
}
