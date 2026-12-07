import { describe, expect, it } from 'vitest';
import { fileDeclaration } from './fileUpload';

describe('сведения о файле для сервера', () => {
  it('имя, размер, длительность и число частей', () => {
    expect(fileDeclaration({ name: 'a.m4a', size: 10 }, 1000, 1)).toEqual({
      name: 'a.m4a',
      sizeBytes: 10,
      durationMs: 1000,
      parts: 1,
    });
  });

  it('длинное имя обрезается, неполные сведения не отправляются', () => {
    expect(fileDeclaration({ name: 'я'.repeat(300), size: 1 }, 1, 1)?.name).toHaveLength(255);
    expect(fileDeclaration({ name: '  ', size: 1 }, 1, 1)).toBeUndefined();
    expect(fileDeclaration({ size: 1 }, 1, 1)).toBeUndefined();
    expect(fileDeclaration({ name: 'a', size: 0 }, 1, 1)).toBeUndefined();
    expect(fileDeclaration({ name: 'a', size: 1 }, 0, 0)).toBeUndefined();
  });
});
