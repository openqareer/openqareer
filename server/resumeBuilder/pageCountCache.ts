import { createHash } from 'node:crypto';
import type { BuilderResume } from '../../shared/resumeBuilder/model';
import type { ResumePhoto } from './resumePhoto';

/** Сколько ответов держим: по одному на роль и версию профиля, самые давние уходят первыми. */
const MAX_ENTRIES = 2_000;

/**
 * Ключ: кандидат, шаблон, всё, что попадает в файл (данные резюме и фото). Меняется профиль,
 * роль или фото — ключ другой, и страницы считаются заново; без изменений ответ берётся отсюда.
 */
export function pageCountKey(
  candidateId: string,
  template: string,
  resume: BuilderResume,
  photo: ResumePhoto | null,
): string {
  const hash = createHash('sha256');
  hash.update(JSON.stringify([template, resume]));
  if (photo) hash.update(photo.format).update(photo.bytes);
  return `${candidateId}:${hash.digest('hex')}`;
}

/** Число страниц PDF по ключу, в памяти процесса: после перезапуска один раз считается заново. */
export class PageCountCache {
  private readonly entries = new Map<string, number>();

  get(key: string): number | undefined {
    const pages = this.entries.get(key);
    if (pages === undefined) return undefined;
    // Прочитанное уходит в конец: давним остаётся то, чем давно не пользовались.
    this.entries.delete(key);
    this.entries.set(key, pages);
    return pages;
  }

  set(key: string, pages: number): void {
    this.entries.delete(key);
    this.entries.set(key, pages);
    if (this.entries.size > MAX_ENTRIES) {
      const oldest = this.entries.keys().next().value;
      if (oldest !== undefined) this.entries.delete(oldest);
    }
  }
}
