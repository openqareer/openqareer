import { pluralRu } from '../../../../shared/pluralRu';
import { displayYear } from '../../resume/experienceDate';
import type { ResumeExperienceInput } from '../../resume/resumeTypes';
import { periodLabel } from './profileModel';

const YEARS: [string, string, string] = ['год', 'года', 'лет'];
/** Сколько ролей, резюме и версий видно на 390 до «Ещё N» (макет G8). */
export const MOBILE_SHOWN = 2;

/** Первые строки списка и сколько осталось; раскрытый список — целиком. */
export function foldList<T>(
  items: readonly T[],
  open: boolean,
): { readonly shown: readonly T[]; readonly rest: number } {
  // Ради одной строки «Ещё 1» не прячем: она заняла бы то же место.
  if (open || items.length <= MOBILE_SHOWN + 1) return { shown: items, rest: 0 };
  return { shown: items.slice(0, MOBILE_SHOWN), rest: items.length - MOBILE_SHOWN };
}

/** Ширина строки облака навыков на 390 и оценка ширины чипа по макету G8. */
const CLOUD_WIDTH = 250;
const CHAR_WIDTH = 8;
const CHIP_PADDING = 36;
const CHIP_GAP = 8;

function endYear(entry: ResumeExperienceInput, now: Date): number {
  return entry.current ? now.getFullYear() : Number(displayYear(entry.endDate));
}

/** «2018 — сейчас · 8 лет» над должностью; без обоих годов стажа нет. */
export function jobYears(entry: ResumeExperienceInput, now: Date): string {
  const start = Number(displayYear(entry.startDate));
  const end = endYear(entry, now);
  const length = start && end ? end - start : 0;
  return [periodLabel(entry), length > 0 ? pluralRu(length, YEARS) : '']
    .filter(Boolean)
    .join(' · ');
}

/** «18 лет» в заголовке «Опыт»: от первого года начала до последнего года работы. */
export function totalYears(experience: readonly ResumeExperienceInput[], now: Date): string {
  const starts = experience.map((entry) => Number(displayYear(entry.startDate))).filter(Boolean);
  const ends = experience.map((entry) => endYear(entry, now)).filter(Boolean);
  if (starts.length === 0 || ends.length === 0) return '';
  const length = Math.max(...ends) - Math.min(...starts);
  return length > 0 ? pluralRu(length, YEARS) : '';
}

/** Навыки, помещающиеся в строку; остальные — под «ещё N». Первый виден всегда. */
export function cloudSkills(names: readonly string[]): {
  readonly shown: readonly string[];
  readonly rest: number;
} {
  const widths = names.map((name) => name.length * CHAR_WIDTH + CHIP_PADDING + CHIP_GAP);
  const fits = widths.findIndex(
    (_, index) =>
      index > 0 && widths.slice(0, index + 1).reduce((sum, w) => sum + w, 0) > CLOUD_WIDTH,
  );
  const shown = fits === -1 ? names : names.slice(0, fits);
  return { shown, rest: names.length - shown.length };
}
