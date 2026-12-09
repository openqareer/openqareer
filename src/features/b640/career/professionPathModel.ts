import type { RoleRow } from './rolesModel';

export interface ProfessionRequirement {
  readonly name: string;
  readonly vacancies: number;
  readonly inProfile: boolean;
}

/** Падежные формы профессии: «продакт-менеджеры», «продакта», «продактом». */
export interface ProfessionForms {
  readonly toBecome: string;
  readonly genitive: string;
  readonly instrumental: string;
}

export interface ProfessionTexts {
  readonly path: string;
  readonly owned: string;
  readonly check: string;
  readonly responses: string;
}

/** B669: тексты пути склоняют профессию; без форм — общие тексты с её названием. */
export function professionTexts(
  target: string,
  forms: ProfessionForms | null | undefined,
): ProfessionTexts {
  if (!forms)
    return {
      path: `Путь в профессию «${target}»`,
      owned: 'Что уже есть для новой профессии',
      check: 'Проверка навыков профессии',
      responses: 'Отклики в новой роли',
    };
  return {
    path: `Путь в ${forms.toBecome}`,
    owned: `Что уже есть для ${forms.genitive}`,
    check: `Проверка навыков ${forms.genitive}`,
    responses: 'Отклики в новой роли',
  };
}

const key = (value: string): string => value.trim().toLocaleLowerCase('ru');

function requirementWord(total: number): string {
  const mod10 = total % 10;
  const mod100 = total % 100;
  return mod10 === 1 && mod100 !== 11 ? 'требования' : 'требований';
}

/** «4 из 9 требований»: сколько частых требований профессии уже есть в профиле. */
export function requirementsMeta(requirements: readonly ProfessionRequirement[]): string {
  const owned = requirements.filter((item) => item.inProfile).length;
  return `${owned} из ${requirements.length} ${requirementWord(requirements.length)}`;
}

/**
 * Общие навыки управления есть почти у любой руководящей роли (B741): по ним
 * COO оказывался «ближе всех» к продакт-менеджеру. В счёт общих требований
 * они не идут.
 */
const GENERAL_MANAGEMENT = new Set(
  [
    'Управление командой',
    'Управление рисками',
    'Стратегическое планирование',
    'P&L',
    'OKR',
    'KPI',
    'OKR/KPI',
    'Team management',
    'Risk management',
    'Strategic planning',
  ].map(key),
);

/**
 * Промежуточная роль: роль по профилю с вакансиями, у которой больше всего общих
 * требований с целевой профессией, не считая общих навыков управления. Без общих требований промежуточной роли нет.
 */
export function bridgeRole(
  rows: readonly RoleRow[],
  target: string,
  requirements: readonly ProfessionRequirement[],
): RoleRow | null {
  const wanted = new Set(
    requirements.map((item) => key(item.name)).filter((name) => !GENERAL_MANAGEMENT.has(name)),
  );
  const scored = rows
    .filter((row) => key(row.title) !== key(target) && (row.vacancies ?? 0) > 0)
    .map((row) => ({
      row,
      overlap: row.requirements.filter((name) => wanted.has(key(name))).length,
    }))
    .filter((entry) => entry.overlap > 0)
    .sort((a, b) => b.overlap - a.overlap || (b.row.vacancies ?? 0) - (a.row.vacancies ?? 0));
  return scored[0]?.row ?? null;
}

const thousands = (value: number): number => Math.round(value / 1000);

export function formatFork(min: number, max: number): string {
  return `${thousands(min)}–${thousands(max)} тыс. ₽`;
}

export type IncomeShift =
  | { readonly kind: 'lower' | 'higher'; readonly from: number; readonly to: number }
  | { readonly kind: 'same' };

/** Насколько вилка ниже или выше нынешнего дохода, в процентах от него. */
export function incomeShift(min: number, max: number, current: number): IncomeShift {
  const pct = (value: number) => Math.round((Math.abs(current - value) / current) * 100);
  if (max < current) return { kind: 'lower', from: pct(max), to: pct(min) };
  if (min > current) return { kind: 'higher', from: pct(min), to: pct(max) };
  return { kind: 'same' };
}

function plural(count: number, one: string, many: string): string {
  return count % 10 === 1 && count % 100 !== 11 ? one : many;
}

/** «118 вакансий», «41 вакансия»: число и слово в одной строке. */
export function vacanciesCount(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  const word =
    mod10 === 1 && mod100 !== 11
      ? 'вакансия'
      : mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)
        ? 'вакансии'
        : 'вакансий';
  return `${count} ${word}`;
}

/** «Не хватает 2 навыков и одной истории.» — навыки профессии плюс пример из опыта. */
export function missingLine(missing: number): string {
  if (missing <= 0) return 'Не хватает одной истории.';
  return `Не хватает ${missing} ${plural(missing, 'навыка', 'навыков')} и одной истории.`;
}

/** Разбор «220–280 тыс. ₽» из строки роли; `null`, если вилки нет. */
export function parseWage(
  wage: string | null,
): { readonly min: number; readonly max: number } | null {
  const match = wage?.match(/(\d+)\s*[–-]\s*(\d+)\s*тыс/u);
  return match ? { min: Number(match[1]) * 1000, max: Number(match[2]) * 1000 } : null;
}

/** «от 8 % меньше до 17 % больше, чем сейчас»: вилка относительно нынешнего дохода. */
export function shiftPhrase(min: number, max: number, current: number): string {
  const low = Math.round(((min - current) / current) * 100);
  const high = Math.round(((max - current) / current) * 100);
  if (low >= 0) return `от ${low} % до ${high} % больше, чем сейчас`;
  if (high <= 0) return `от ${-high} % до ${-low} % меньше, чем сейчас`;
  return `от ${-low} % меньше до ${high} % больше, чем сейчас`;
}
