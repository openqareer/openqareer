/**
 * B795: окно hh.ru одно. Чтение чатов и отправка ответа идут по очереди: переход чтения посреди
 * отправки оставил бы её без исхода.
 */
let tail: Promise<unknown> = Promise.resolve();

export function withHhWindow<T>(run: () => Promise<T>): Promise<T> {
  const next = tail.then(run);
  tail = next.catch(() => undefined);
  return next;
}
