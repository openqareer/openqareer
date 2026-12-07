import { describe, expect, it } from 'vitest';
import {
  chatReadyLine,
  editsReadyLine,
  hhConfirmLine,
  missingRequiredLine,
  quotaLine,
  resumeFitLine,
} from './phoneTexts';

describe('тексты состояний отклика на 390 (g06z)', () => {
  it('подтверждение hh.ru перечисляет только то, что уйдёт', () => {
    expect(hhConfirmLine('Руководитель', 4)).toBe('Письмо, резюме «Руководитель» и 4 ответа анкеты');
    expect(hhConfirmLine('Руководитель', 0)).toBe('Письмо и резюме «Руководитель»');
    expect(hhConfirmLine(undefined, 0)).toBe('Письмо и резюме');
  });

  it('итоги в лимите — без «за месяц»: воронка считает всё время', () => {
    const funnel = { saved: 0, applied: 15, responded: 2, interview: 2, offer: 1, rejected: 0 };
    expect(quotaLine(funnel)).toBe('20 откликов, 3 приглашения.');
  });

  it('сверка резюме: подходит или пропуски; нечего сверять — строки нет', () => {
    expect(resumeFitLine({ status: 'fits', matched: ['a', 'b'], missing: ['c'] })).toBe(
      'Подходит: 2 из 3 требований',
    );
    expect(resumeFitLine({ status: 'gaps', matched: [], missing: ['логистика'] })).toBe(
      'Есть пропуски: нет логистика',
    );
    expect(resumeFitLine({ status: 'unread', matched: [], missing: [] })).toBeNull();
    expect(resumeFitLine(undefined)).toBeNull();
  });

  it('правки, анкета в чате и обязательные вопросы', () => {
    expect(editsReadyLine(3)).toBe('3 правки готовы для hh.ru');
    expect(editsReadyLine(1)).toBe('1 правка готова для hh.ru');
    expect(chatReadyLine(5)).toBe('5 вопросов, ответы готовы');
    expect(missingRequiredLine(['Когда готовы выйти'])).toBe(
      'Ответьте на обязательные: «Когда готовы выйти»',
    );
  });
});
