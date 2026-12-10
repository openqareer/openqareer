/** Вход dist/web-refresh-worker.mjs: одно чтение, части — сообщениями, затем выход. */
import { parentPort, workerData } from 'node:worker_threads';
import { readWebRefresh, type WebRefreshInput } from './refreshParts';

async function main(): Promise<void> {
  try {
    for await (const part of readWebRefresh(workerData as WebRefreshInput))
      parentPort?.postMessage({ part });
    parentPort?.postMessage({ done: true });
  } catch (error: unknown) {
    parentPort?.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
}

void main();
