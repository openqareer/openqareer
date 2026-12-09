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

  it('допускает разницу размера кнопки до 2 px', () => {
    const result = compareState([item('btn', 'ok')], [item('btn', 'ok', { w: 102, h: 43 })]);
    expect(result.verdict).toBe('совпадает');
  });
});
