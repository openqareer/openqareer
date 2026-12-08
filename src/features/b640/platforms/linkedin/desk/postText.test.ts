import { describe, expect, it } from 'vitest';
import { splitExcerpt } from './postText';

describe('splitExcerpt', () => {
  it('первое предложение — заголовок, остальное — текст без повтора', () => {
    expect(splitExcerpt('Как мы ушли от простоев. Три года мы грузили ночью.')).toEqual({
      title: 'Как мы ушли от простоев',
      body: 'Три года мы грузили ночью.',
    });
  });
  it('вопрос остаётся с вопросительным знаком', () => {
    expect(splitExcerpt('Кого мы ищем? Руководителя склада.').title).toBe('Кого мы ищем?');
  });
  it('короткий отрывок — только заголовок', () => {
    expect(splitExcerpt('Пост 1')).toEqual({ title: 'Пост 1', body: null });
  });
  it('длинное предложение без паузы: заголовок обрезан, текст целиком', () => {
    const long = 'а'.repeat(100);
    expect(splitExcerpt(long)).toEqual({ title: `${'а'.repeat(80)}…`, body: long });
  });
  it('пустой отрывок', () => {
    expect(splitExcerpt('  ')).toEqual({ title: 'Пост из ленты', body: null });
  });
});
