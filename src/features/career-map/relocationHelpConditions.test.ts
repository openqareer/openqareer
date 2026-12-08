import { describe, expect, it } from 'vitest';
import {
  decisionProfileToSearchConditions,
  searchConditionsToDecisionProfile,
} from './careerConditionsStorage';

/** B839: «Вернуть прежнее» обязано отправить false, иначе сервер сохранит прежнее true. */
describe('условия ↔ профиль: помощь с переездом', () => {
  it('профиль без поля читается как выключено и уходит явным false', () => {
    const conditions = decisionProfileToSearchConditions({ workFormats: [] });

    expect(conditions.geography.relocationHelpOnly).toBe(false);
    expect(searchConditionsToDecisionProfile(conditions).relocationHelpOnly).toBe(false);
  });

  it('включённое переживает круг', () => {
    const conditions = decisionProfileToSearchConditions({ relocationHelpOnly: true });

    expect(searchConditionsToDecisionProfile(conditions).relocationHelpOnly).toBe(true);
  });
});
