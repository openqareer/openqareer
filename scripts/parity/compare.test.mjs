import { describe, expect, it } from 'vitest';
import { compareState } from './compare.mjs';

const item = (r, t, extra = {}) => ({
  r,
  t,
  w: 100,
  h: 44,
  fs: '16px',
  fw: '700',
  br: '12px',
  ...extra,
});

describe('compareState', () => {
  it('совпадает, когда подписи найдены и стили равны', () => {
    const mock = [item('h2', 'отклики'), item('btn', 'настроить')];
    expect(compareState(mock, [...mock]).verdict).toBe('совпадает');
  });

  it('называет кегль, который не совпал', () => {
    const result = compareState([item('h2', 'отклики')], [item('h2', 'отклики', { fs: '14px' })]);
    expect(result.verdict).toBe('не совпадает');
    expect(result.diffs[0]).toContain('fs: 14px вместо 16px');
  });

  it('не совпадает, когда подписей макета в сборке мало', () => {
    const mock = [item('btn', 'a'), item('btn', 'b'), item('btn', 'c')];
    const result = compareState(mock, [item('btn', 'a')]);
    expect(result.verdict).toBe('не совпадает');
    expect(result.missing).toEqual(['btn «b»', 'btn «c»']);
  });

  it('допускает разницу размера до 1 px', () => {
    const result = compareState([item('btn', 'ok')], [item('btn', 'ok', { w: 101, h: 43 })]);
    expect(result.verdict).toBe('совпадает');
  });

  it('видит смещение блока больше 1 px', () => {
    const result = compareState(
      [item('card', 'a', { x: 0, y: 10 })],
      [item('card', 'a', { x: 0, y: 13 })],
    );
    expect(result.diffs[0]).toContain('y: 13 вместо 10');
  });

  it('считает 50 % и 9999px одним кругом', () => {
    const result = compareState(
      [item('btn', 'ok', { br: '50%' })],
      [item('btn', 'ok', { br: '9999px' })],
    );
    expect(result.verdict).toBe('совпадает');
  });

  it('не сверяет флажки по подписи on', () => {
    const result = compareState([item('field', 'on', { w: 40 })], [item('field', 'on', { w: 51 })]);
    expect(result.verdict).toBe('совпадает');
  });

  it('даёт запас 4 % на шрифт только кнопкам и чипам и отмечает его', () => {
    const btn = compareState(
      [item('btn', 'a', { x: 0, w: 100 })],
      [item('btn', 'a', { x: 0, w: 96 })],
    );
    expect(btn.verdict).toBe('совпадает');
    expect(btn.slack).toBe(1);
    const card = compareState(
      [item('card', 'a', { x: 0, w: 100 })],
      [item('card', 'a', { x: 0, w: 96 })],
    );
    expect(card.verdict).toBe('не совпадает');
  });

  it('13,3333px кнопки в макете равен токену сборки 13 или 14', () => {
    const mock = [item('btn', 'сохранить', { fs: '13.3333px' })];
    expect(compareState(mock, [item('btn', 'сохранить', { fs: '14px' })]).diffs).toEqual([]);
    expect(compareState(mock, [item('btn', 'сохранить', { fs: '13px' })]).diffs).toEqual([]);
    expect(compareState(mock, [item('btn', 'сохранить', { fs: '16px' })]).diffs).toHaveLength(1);
  });
});
