import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** Тот же предел, что в `deploy/openqareer-activate`: больший релиз хост не принимает. */
export const RELEASE_UNPACKED_LIMIT_BYTES = 67108864;

/** Сумма размеров файлов — так же считает активация по списку архива. */
export function unpackedBytesOf(dir) {
  return readdirSync(dir, { withFileTypes: true }).reduce((total, entry) => {
    const path = join(dir, entry.name);
    return total + (entry.isDirectory() ? unpackedBytesOf(path) : statSync(path).size);
  }, 0);
}

/** Прод 08.12: перебор обнаруживался только при активации, и все выкаты вставали. */
export function assertReleaseFits(dir, limit = RELEASE_UNPACKED_LIMIT_BYTES) {
  const bytes = unpackedBytesOf(dir);
  if (bytes > limit) {
    throw new Error(`release is ${bytes} bytes unpacked, the host accepts at most ${limit}`);
  }
  return bytes;
}
