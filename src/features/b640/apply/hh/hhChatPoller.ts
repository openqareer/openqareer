import type { ChatRequestOutcome, ChatRequestTask } from '../../../../../shared/applicationChat';
import {
  invokeDesktopCommand,
  isTauriEnvironment,
} from '../../../../services/desktop/desktopBridge';
import {
  claimChatRequest,
  listChatRequests,
  reportChatRequest,
  saveApplicationChat,
} from '../data/applicationChatApi';
import { logConnectorDiagnostic } from '../../../connections/connectorSession';
import { withHhWindow } from './hhWindowTurn';

/** B795: как часто настольное приложение спрашивает, не нажал ли кандидат «Отправить» с телефона. */
export const HH_CHAT_POLL_MS = 60 * 1000;

/** Что приложение умеет сделать с чатом в окне hh.ru; подменяется в тестах. */
export interface HhChatDriver {
  /** Свободно ли окно: идущий отклик и входящего человека не перебивать. */
  free(): Promise<boolean>;
  /** Есть ли живой вход на hh.ru. */
  ready(): Promise<boolean>;
  send(task: ChatRequestTask): Promise<string>;
  /** Исход неясен: перечитать чат, чтобы дошедший ответ не остался «неотправленным». */
  confirm(task: ChatRequestTask): Promise<void>;
  /** Читает чат по просьбе кандидата и отдаёт его серверу. */
  open(task: ChatRequestTask): Promise<boolean>;
}

const windowDriver: HhChatDriver = {
  async free() {
    return (await invokeDesktopCommand<boolean>('hh_chat_window_free', {})) === true;
  },
  async ready() {
    // Код окна грузится только под задание, чтобы не утяжелять кабинет. Вход здесь не проверяется
    // по странице: после чтения окно стоит на chatik.hh.ru, где метки соискателя нет. Отправка сама
    // грузит список откликов и отвечает `logged_out`, если входа нет.
    const { ensureHhWindow } = await import('./hhWindow');
    return (await ensureHhWindow()) === 'ready';
  },
  async send(task) {
    const report = await invokeDesktopCommand<{ outcome: string }>('run_hh_chat_send', {
      request: { chatId: task.chatId, idempotencyKey: task.id, text: task.text },
    });
    return report?.outcome ?? 'error';
  },
  async confirm(task) {
    const { readOpenedChat } = await import('./hhChatReading');
    const sync = await readOpenedChat(task.chatId, undefined, { onlyRead: true });
    if (sync) await saveApplicationChat(task.applicationId, sync);
  },
  async open(task) {
    const { readOpenedChat } = await import('./hhChatReading');
    const sync = await readOpenedChat(task.chatId);
    if (!sync) return false;
    await saveApplicationChat(task.applicationId, sync);
    return true;
  },
};

/** `unclear` — запрос мог дойти до площадки. */
async function perform(
  task: ChatRequestTask,
  driver: HhChatDriver,
): Promise<ChatRequestOutcome | 'unclear'> {
  if (!(await driver.free())) return 'busy';
  if (!(await driver.ready())) return refused(task, 'window_not_ready');
  if (task.kind === 'open') {
    return (await driver.open(task)) ? 'done' : refused(task, 'chat_not_read');
  }
  const outcome = await driver.send(task);
  // Окно занято откликом: просьба вернётся в очередь, ничего не отправлено.
  if (outcome === 'busy') return 'busy';
  if (outcome === 'unknown') {
    logStep(task, 'unclear');
    return 'unclear';
  }
  return outcome === 'sent' ? 'done' : refused(task, outcome);
}

/** Одна строка без текста и адресов в журнал приложения: по ней видно, где просьба остановилась. */
function logStep(task: ChatRequestTask, code: string): void {
  logConnectorDiagnostic(
    'hh-chat-request',
    task.kind,
    code.replace(/[^a-z0-9_]/giu, '_').slice(0, 48),
  );
}

function thrownCode(error: unknown): string {
  if (typeof error === 'string') return error;
  return error instanceof Error ? error.message : 'unknown';
}

function refused(task: ChatRequestTask, code: string): 'failed' {
  logStep(task, code);
  return 'failed';
}

async function execute(task: ChatRequestTask, driver: HhChatDriver): Promise<ChatRequestOutcome> {
  const outcome = await perform(task, driver);
  if (outcome !== 'unclear') {
    await reportChatRequest(task.id, outcome);
    return outcome;
  }
  await reportChatRequest(task.id, 'failed');
  await driver.confirm(task);
  return 'failed';
}

/**
 * Один шаг: просьбы по очереди, каждая один раз. Первая же неудача (проверка, выход, отказ)
 * останавливает шаг: остальные ждут следующего.
 */
export async function runHhChatRequestsOnce(driver: HhChatDriver = windowDriver): Promise<void> {
  for (const queued of await listChatRequests()) {
    const task = await claimChatRequest(queued.id);
    if (!task) continue;
    const outcome = await withHhWindow(() => execute(task, driver)).catch(
      async (error: unknown): Promise<ChatRequestOutcome> => {
        logStep(task, `threw_${thrownCode(error)}`);
        await reportChatRequest(task.id, 'failed');
        return 'failed';
      },
    );
    if (outcome !== 'done') return;
  }
}

let running = false;
let requested = false;

/** Шаг без наложения на идущий; просьба во время шага исполняется сразу после него. */
function step(): void {
  if (running) return;
  running = true;
  requested = false;
  runHhChatRequestsOnce()
    .catch(() => undefined)
    .finally(() => {
      running = false;
      if (requested) step();
    });
}

/** Кандидат нажал в самом приложении: не ждать очередного опроса. */
export function requestHhChatStep(): void {
  if (!isTauriEnvironment()) return;
  requested = true;
  step();
}

/** Опрос только в настольном приложении; возвращает остановку. */
export function startHhChatPoller(intervalMs: number = HH_CHAT_POLL_MS): () => void {
  if (!isTauriEnvironment()) return () => undefined;
  step();
  const timer = setInterval(step, intervalMs);
  return () => clearInterval(timer);
}
