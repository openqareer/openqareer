import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { nextTurn } from '../data/chunkedRows';
import { readWebRefresh, type WebRefreshInput, type WebRefreshPart } from './refreshParts';

/** dist/web-refresh-worker.mjs рядом с dist/server.mjs. */
export const WEB_REFRESH_WORKER_FILE = 'web-refresh-worker.mjs';

export interface RunWebRefreshOptions {
  /** Тесты; по умолчанию файл рядом с запущенным бандлом. */
  readonly workerFile?: string;
}

type Reply = { part?: WebRefreshPart; done?: true; error?: string };

function defaultWorkerFile(): string {
  return join(dirname(process.argv[1] ?? ''), WEB_REFRESH_WORKER_FILE);
}

/** Без собранного файла (тесты, dev) части идут в процессе, каждая — с тактом между ними. */
async function inProcess(
  input: WebRefreshInput,
  onPart: (part: WebRefreshPart) => void,
): Promise<void> {
  for await (const part of readWebRefresh(input)) {
    onPart(part);
    await nextTurn();
  }
}

/**
 * Чтение веб-обновления в потоке: каждая часть — своё сообщение, главный поток только принимает
 * её в память. Ошибка потока отклоняет обещание; поток по завершении закрывается.
 */
export function runWebRefresh(
  input: WebRefreshInput,
  onPart: (part: WebRefreshPart) => void,
  options: RunWebRefreshOptions = {},
): Promise<void> {
  const workerFile = options.workerFile ?? defaultWorkerFile();
  if (!workerFile || !existsSync(workerFile)) return inProcess(input, onPart);
  return new Promise((resolve, reject) => {
    let settled = false;
    const worker = new Worker(workerFile, { workerData: input });
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      void worker.terminate();
      if (error) reject(error);
      else resolve();
    };
    worker.on('message', (reply: Reply) => {
      if (settled) return;
      if (reply.error !== undefined) finish(new Error(reply.error));
      else if (reply.done) finish();
      else if (reply.part) {
        try {
          onPart(reply.part);
        } catch (error: unknown) {
          finish(error instanceof Error ? error : new Error(String(error)));
        }
      }
    });
    worker.once('error', (error: Error) => finish(error));
    worker.once('exit', (code) =>
      finish(settled ? undefined : new Error(`web-refresh worker exited with code ${code}`)),
    );
  });
}
