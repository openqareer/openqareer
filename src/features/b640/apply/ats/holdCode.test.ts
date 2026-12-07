import { describe, expect, it, vi } from 'vitest';
import { holdCode } from './useAtsWindow';

describe('замок кода и «Отправить снова» (B843)', () => {
  it('пока уходит код, повтор по той же вакансии не начинается; после — можно', async () => {
    let finish: () => void = () => undefined;
    const sending = holdCode('v1', () => new Promise<void>((resolve) => (finish = resolve)));
    const restart = vi.fn(async () => undefined);

    await expect(holdCode('v1', restart)).rejects.toThrow('code_busy');
    expect(restart).not.toHaveBeenCalled();
    await holdCode('v2', restart);

    finish();
    await sending;
    await holdCode('v1', restart);
    expect(restart).toHaveBeenCalledTimes(2);
  });

  it('ошибка внутри замок не оставляет', async () => {
    await expect(holdCode('v3', () => Promise.reject(new Error('x')))).rejects.toThrow('x');
    await expect(holdCode('v3', async () => 1)).resolves.toBe(1);
  });
});
