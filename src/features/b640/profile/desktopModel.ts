import { pluralRu } from '../../../../shared/pluralRu';
import { displayYear } from '../../resume/experienceDate';
import type { ResumeExperienceInput } from '../../resume/resumeTypes';

const YEARS: [string, string, string] = ['год', 'года', 'лет'];

function endYear(entry: ResumeExperienceInput, now: Date): number {
  return entry.current ? now.getFullYear() : Number(displayYear(entry.endDate));
}

/** «2018 – сейчас · 8 лет», «2011–2018 · 7 лет» (макет g08). */
export function desktopYears(entry: ResumeExperienceInput, now: Date): string {
  const from = displayYear(entry.startDate);
  const to = entry.current ? 'сейчас' : displayYear(entry.endDate);
  const dash = entry.current ? ' – ' : '–';
  const range = from && to && from !== to ? `${from}${dash}${to}` : from || to;
  const length = Number(from) && endYear(entry, now) ? endYear(entry, now) - Number(from) : 0;
  return [range, length > 0 ? pluralRu(length, YEARS) : ''].filter(Boolean).join(' · ');
}

/** Стаж в заголовке «Опыт»: от первого года начала до последнего года работы. */
export function desktopTotalYears(experience: readonly ResumeExperienceInput[], now: Date): string {
  const starts = experience.map((entry) => Number(displayYear(entry.startDate))).filter(Boolean);
  const ends = experience.map((entry) => endYear(entry, now)).filter(Boolean);
  if (starts.length === 0 || ends.length === 0) return '';
  const length = Math.max(...ends) - Math.min(...starts);
  return length > 0 ? pluralRu(length, YEARS) : '';
}

/** Предложный падеж известных городов; для остальных остаётся как введён. */
const CITY_IN: Readonly<Record<string, string>> = {
  Москва: 'Москве',
  'Санкт-Петербург': 'Санкт-Петербурге',
  Новосибирск: 'Новосибирске',
  Екатеринбург: 'Екатеринбурге',
  Казань: 'Казани',
  'Нижний Новгород': 'Нижнем Новгороде',
  Челябинск: 'Челябинске',
  Самара: 'Самаре',
  Омск: 'Омске',
  'Ростов-на-Дону': 'Ростове-на-Дону',
  Уфа: 'Уфе',
  Красноярск: 'Красноярске',
  Воронеж: 'Воронеже',
  Пермь: 'Перми',
  Волгоград: 'Волгограде',
  Краснодар: 'Краснодаре',
  Саратов: 'Саратове',
  Тюмень: 'Тюмени',
  Тольятти: 'Тольятти',
  Ижевск: 'Ижевске',
  Иркутск: 'Иркутске',
  Ульяновск: 'Ульяновске',
  Хабаровск: 'Хабаровске',
  Ярославль: 'Ярославле',
  Владивосток: 'Владивостоке',
  Томск: 'Томске',
  Оренбург: 'Оренбурге',
  Кемерово: 'Кемерове',
  Рязань: 'Рязани',
  Астрахань: 'Астрахани',
  Пенза: 'Пензе',
  Липецк: 'Липецке',
  Тула: 'Туле',
  Калининград: 'Калининграде',
  Сочи: 'Сочи',
  Минск: 'Минске',
  Алматы: 'Алматы',
  Астана: 'Астане',
  Ташкент: 'Ташкенте',
  Тбилиси: 'Тбилиси',
  Ереван: 'Ереване',
  Белград: 'Белграде',
  Дубай: 'Дубае',
};

export function cityIn(city: string): string | null {
  return CITY_IN[city] ?? null;
}

/** «Живу в Москве»; город вне списка остаётся как есть: «Живу в Dubai». */
export function livesIn(city: string): string {
  return `Живу в ${cityIn(city) ?? city}`;
}

const CEFR_RU: Readonly<Record<string, string>> = {
  A1: 'начальный',
  A2: 'базовый',
  B1: 'средний',
  B2: 'выше среднего',
  C1: 'продвинутый',
  C2: 'свободный',
};

/** «B1, средний»; без уровня подписи нет. */
export function languageLevel(level: string | null): string {
  if (!level) return '';
  return CEFR_RU[level] ? `${level}, ${CEFR_RU[level]}` : level;
}

const SHORT_DAY = new Intl.DateTimeFormat('ru-RU', {
  day: '2-digit',
  month: '2-digit',
  timeZone: 'Europe/Moscow',
});

/** «сегодня» или «28.11» у резюме под вакансию. */
export function shortDay(iso: string, now: Date): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const day = SHORT_DAY.format(date);
  return day === SHORT_DAY.format(now) ? 'сегодня' : day;
}
