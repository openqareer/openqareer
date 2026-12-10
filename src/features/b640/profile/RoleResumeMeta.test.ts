import { describe, expect, it } from 'vitest';
import { resumeMetaLine } from './RoleResumeMeta';

describe('resumeMetaLine', () => {
  it('языки и страницы через точку, число — со склонением', () => {
    expect(resumeMetaLine('Русский и английский', 2)).toBe('Русский и английский · 2 страницы');
    expect(resumeMetaLine('Русский', 1)).toBe('Русский · 1 страница');
    expect(resumeMetaLine(null, 5)).toBe('5 страниц');
  });

  it('что неизвестно, того в строке нет', () => {
    expect(resumeMetaLine('Русский', null)).toBe('Русский');
    expect(resumeMetaLine(null, null)).toBeNull();
  });
});
