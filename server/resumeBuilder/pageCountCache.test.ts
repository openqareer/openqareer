import { describe, expect, it } from 'vitest';
import { SAMPLE_BUILDER_RESUME } from '../../shared/resumeBuilder/model';
import { PageCountCache, pageCountKey } from './pageCountCache';

const PHOTO = { bytes: Buffer.from([1, 2, 3]), format: 'png' } as const;

describe('pageCountKey', () => {
  it('одинаковые данные — один ключ; кандидат, шаблон, текст и фото его меняют', () => {
    const base = pageCountKey('c1', 'strict', SAMPLE_BUILDER_RESUME, null);
    expect(pageCountKey('c1', 'strict', { ...SAMPLE_BUILDER_RESUME }, null)).toBe(base);
    expect(pageCountKey('c2', 'strict', SAMPLE_BUILDER_RESUME, null)).not.toBe(base);
    expect(pageCountKey('c1', 'modern', SAMPLE_BUILDER_RESUME, null)).not.toBe(base);
    expect(pageCountKey('c1', 'strict', { ...SAMPLE_BUILDER_RESUME, about: 'x' }, null)).not.toBe(
      base,
    );
    expect(pageCountKey('c1', 'strict', SAMPLE_BUILDER_RESUME, PHOTO)).not.toBe(base);
  });
});

describe('PageCountCache', () => {
  it('помнит число страниц по ключу', () => {
    const cache = new PageCountCache();
    expect(cache.get('a')).toBeUndefined();
    cache.set('a', 2);
    expect(cache.get('a')).toBe(2);
  });
});
