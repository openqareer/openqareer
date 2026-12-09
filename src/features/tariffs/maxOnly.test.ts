import { describe, expect, it } from 'vitest';
import { TARIFF_GRID } from '../b640/account/tariffGrid';
import { COMPARISON_STEPS, TARIFF_LEVELS } from './tariffsData';

/** Сетка лендинга (06.12): LinkedIn и автоотклики («скоро») — только Max. */
describe('LinkedIn и автоотклики только на Max', () => {
  it('карточки тарифов ниже Max не обещают ни LinkedIn-услуг, ни автооткликов', () => {
    for (const level of TARIFF_LEVELS.filter((item) => item.id === 'go' || item.id === 'pro')) {
      const text = [level.sub, level.promise, ...level.vol, ...level.auto].join(' ');
      expect(text).not.toMatch(/LinkedIn|Автоотклик/u);
    }
    const max = TARIFF_LEVELS.find((item) => item.id === 'max')!;
    expect(max.vol).toContain('Ведение аккаунта и оптимизация профиля LinkedIn');
    expect(max.vol).toContain('Автоотклики (скоро)');
  });

  it('таблица сравнения и сетка кабинета относят их к Max', () => {
    const steps = COMPARISON_STEPS.filter((step) => /LinkedIn|Автоотклик/u.test(step.title));
    expect(steps.map((step) => step.tierIndex)).toEqual([3, 3]);
    expect(
      TARIFF_GRID.map((tier) => tier.rows.find((item) => item.label === 'LinkedIn')?.value),
    ).toEqual(['нет', 'нет', 'нет', 'есть']);
    const soon = TARIFF_GRID.filter((tier) => /автоотклики/u.test(tier.lead));
    expect(soon.map((tier) => tier.id)).toEqual(['max']);
  });
});
