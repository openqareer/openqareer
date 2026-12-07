export function isSqliteBusy(error: unknown): boolean {
  const text =
    error instanceof Error ? `${error.message} ${(error as { code?: string }).code ?? ''}` : '';
  return /SQLITE_BUSY|database is locked/iu.test(text);
}

const BUSY_RETRIES = 3;
const BUSY_PAUSE_MS = 30;

/** Короткий повтор при занятой базе; `false` — не удалось, вызывающий пишет предупреждение. */
export function writeWithBusyRetry(operation: () => void): boolean {
  for (let attempt = 0; attempt < BUSY_RETRIES; attempt += 1) {
    try {
      operation();
      return true;
    } catch (error) {
      if (!isSqliteBusy(error)) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, BUSY_PAUSE_MS);
    }
  }
  return false;
}
