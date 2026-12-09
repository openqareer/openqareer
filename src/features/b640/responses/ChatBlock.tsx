import { Fragment, useCallback, useEffect, useState } from 'react';
import type {
  ApplicationChatView,
  ChatMessage,
  ChatRequestState,
} from '../../../../shared/applicationChat';
import { hhVacancyIdFromUrl } from '../../../../shared/hhCandidateSession';
import type { ApplicationView } from '../../applications/applicationsApi';
import { CHAT_MESSAGE_MAX_LENGTH } from '../../../../shared/applicationChat';
import {
  askChatOpen,
  askChatReply,
  getApplicationChat,
  markApplicationChatSeen,
} from '../apply/data/applicationChatApi';
import { requestHhChatStep } from '../apply/hh/hhChatPoller';
import { Button, Icon, Link } from '../kit';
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

/** Пока ответ или открытие в работе, переписка перечитывается. */
export const CHAT_PENDING_REFRESH_MS = 5000;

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
  const waiting =
    load.status === 'ready' &&
    (load.view.reply?.state === 'pending' || load.view.opening === 'pending');
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => setAttempt((value) => value + 1), CHAT_PENDING_REFRESH_MS);
    return () => clearInterval(timer);
  }, [waiting]);
  const retry = useCallback(() => {
    setLoad({ status: 'loading' });
    setAttempt((value) => value + 1);
  }, []);
  const apply = useCallback((view: ApplicationChatView) => setLoad({ status: 'ready', view }), []);
  return { load, retry, apply };
}

const DAY = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long' });
const TIME = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit' });

/** Диалог: дата и время стоят перед первой репликой каждого дня. */
function Dialog({
  messages,
  sending,
}: {
  readonly messages: readonly ChatMessage[];
  /** Ответ, который ещё не ушёл. */
  readonly sending: string | null;
}) {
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
      {sending ? (
        <>
          <div className="ch-msg is-mine is-pending">
            <span className="vh">Вы:</span>
            <p>{sending}</p>
          </div>
          <span className="ch-sending" role="status">
            отправляется
          </span>
        </>
      ) : null}
    </div>
  );
}

type Apply = (view: ApplicationChatView) => void;

/** Нажатие кандидата: поставить просьбу и, в самом приложении, сразу исполнить. */
function useAsk(apply: Apply) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const run = (ask: () => Promise<ApplicationChatView>) => {
    setBusy(true);
    setFailed(false);
    ask()
      .then((view) => {
        apply(view);
        requestHhChatStep();
      })
      .catch(() => setFailed(true))
      .finally(() => setBusy(false));
  };
  return { busy, failed, run };
}

function Failure({ text }: { readonly text: string }) {
  return (
    <p className="ch-erow" role="alert">
      <Icon name="warn" />
      <span>{text}</span>
    </p>
  );
}

interface ReplyProps {
  readonly applicationId: string;
  readonly reply: ApplicationChatView['reply'];
  readonly apply: Apply;
}

function ReplyForm({ applicationId, reply, apply }: ReplyProps) {
  const [text, setText] = useState(reply?.state === 'failed' ? reply.text : '');
  const { busy, failed, run } = useAsk(apply);
  const unsent = failed || reply?.state === 'failed';
  const blocked = busy || reply?.state === 'pending' || !text.trim();
  const fieldId = `${applicationId}-reply`;
  return (
    <>
      <div className="field">
        <label htmlFor={fieldId}>Ваш ответ</label>
        <textarea
          id={fieldId}
          rows={3}
          disabled={reply?.state === 'pending'}
          value={text}
          maxLength={CHAT_MESSAGE_MAX_LENGTH}
          onChange={(event) => setText(event.currentTarget.value)}
        />
      </div>
      {unsent ? <Failure text="Ответ не отправлен. Текст сохранён." /> : null}
      <span className="ch-send">
        <Button
          variant="primary"
          disabled={blocked}
          onClick={() => run(() => askChatReply(applicationId, text.trim()))}
        >
          {unsent ? 'Отправить ещё раз' : 'Отправить'}
        </Button>
      </span>
    </>
  );
}

interface OpenProps {
  readonly applicationId: string;
  readonly opening: ChatRequestState | null;
  readonly apply: Apply;
}

function OpenMessage({ applicationId, opening, apply }: OpenProps) {
  const { busy, failed, run } = useAsk(apply);
  return (
    <>
      <p>Пока вы не открыли сообщение, работодатель не видит, что оно прочитано.</p>
      {failed || opening === 'failed' ? <Failure text="Сообщение не открылось." /> : null}
      <Button
        variant="primary"
        busy={busy || opening === 'pending'}
        onClick={() => run(() => askChatOpen(applicationId))}
      >
        Открыть сообщение
      </Button>
    </>
  );
}

interface ConversationProps {
  readonly applicationId: string;
  readonly view: ApplicationChatView;
  readonly apply: Apply;
}

function Conversation({ applicationId, view, apply }: ConversationProps) {
  const { chat, reply, opening } = view;
  if (!chat || (chat.messages.length === 0 && !chat.closed && !chat.unread)) {
    return <p>Сообщений пока нет.</p>;
  }
  const sending = reply?.state === 'pending' ? reply.text : null;
  return (
    <>
      {chat.messages.length > 0 || sending ? (
        <Dialog messages={chat.messages} sending={sending} />
      ) : null}
      {chat.unread ? (
        <OpenMessage applicationId={applicationId} opening={opening} apply={apply} />
      ) : null}
      {chat.closed ? <p className="ch-closed">Работодатель закрыл переписку.</p> : null}
      {!chat.unread && !chat.closed ? (
        <ReplyForm
          // Ушедший или неудачный ответ заново задаёт содержимое поля.
          key={reply?.state ?? 'new'}
          applicationId={applicationId}
          reply={reply}
          apply={apply}
        />
      ) : null}
    </>
  );
}

interface ContentProps {
  readonly applicationId: string;
  readonly load: Load;
  readonly retry: () => void;
  readonly apply: Apply;
}

function Content({ applicationId, load, retry, apply }: ContentProps) {
  if (load.status === 'loading') return null;
  if (load.status === 'error') {
    return (
      <>
        <p role="alert">Переписка не загрузилась.</p>
        <Button onClick={retry}>Повторить</Button>
      </>
    );
  }
  if (!load.view.connected) {
    return (
      <>
        <p>Подключите площадку этой вакансии, чтобы читать и отвечать здесь.</p>
        <Link className="btn is-primary" to={buildNodePath('n03')}>
          Подключить
        </Link>
      </>
    );
  }
  return <Conversation applicationId={applicationId} view={load.view} apply={apply} />;
}

/** «Подключить», «Открыть сообщение» или «Отправить». */
function hasOwnPrimary({ connected, chat }: ApplicationChatView): boolean {
  if (!connected) return true;
  return Boolean(chat && !chat.closed && (chat.unread || chat.messages.length > 0));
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
  const { load, retry, apply } = useChat(applicationId, stamp);
  const shown = load.status === 'ready' ? load.view.chat : null;
  const unseen = shown && !shown.unread ? shown.messages.at(-1) : undefined;
  const unseenAt = unseen?.from === 'employer' ? unseen.sentAt : null;
  const leads = load.status === 'ready' && hasOwnPrimary(load.view);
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
      <Content applicationId={applicationId} load={load} retry={retry} apply={apply} />
    </section>
  );
}
