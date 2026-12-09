import type { VacancyFitView } from '../../../../../../shared/vacancyFit';
import { vacancyFitPercent, vacancyFitTier } from '../../../../../../shared/vacancyFitPercent';
import { pluralRu } from '../../format';
import { fitRows, wishRows, type FitRow } from '../fitRows';

/** Строка требования макета g16: значок по виду, под ней факт из профиля или «Нет в опыте». */
export interface ReqLine {
  readonly id: string;
  readonly text: string;
  readonly kind: 'yes' | 'part' | 'no' | 'unk';
  readonly note: string;
  /** «Проверить» — только у неизвестного пожелания. */
  readonly check: boolean;
}

function factOf(row: FitRow): string {
  return row.evidence.replace(/^частично(?: · )?/u, '');
}

function countedLine(row: FitRow): ReqLine {
  const base = { id: row.id, text: row.text, check: false };
  const fact = factOf(row);
  if (row.status === 'matched') {
    return { ...base, kind: 'yes', note: fact ? `Есть: ${fact}` : 'Есть' };
  }
  if (row.status === 'partial') {
    return { ...base, kind: 'part', note: fact ? `Частично: ${fact}` : 'Частично' };
  }
  return { ...base, kind: 'no', note: 'Нет в опыте' };
}

export function countedLines(view: VacancyFitView | undefined): readonly ReqLine[] {
  return fitRows(view).map(countedLine);
}

/** Пожелания «будет плюсом»: частично — с фактом, остальное неизвестно и проверяется. */
export function wishLines(view: VacancyFitView | undefined): readonly ReqLine[] {
  return wishRows(view).map((row) =>
    row.status === 'partial'
      ? { ...countedLine(row), check: false }
      : { id: row.id, text: row.text, kind: 'unk', note: 'Неизвестно', check: true },
  );
}

const requirementsWord = (total: number): string =>
  pluralRu(total, 'требования', 'требований', 'требований');

/** «6 из 7 требований есть в вашем опыте». */
export function fitTitle(view: VacancyFitView): string {
  const { matched, total } = view.result!.coverage;
  return `${matched} из ${total} ${requirementsWord(total)} есть в вашем опыте`;
}

/** Текст «Как посчитано»: тот же счёт, что делает сервер (частичное — половина). */
export function howText(view: VacancyFitView): string {
  const percent = vacancyFitPercent(view) ?? 0;
  const { matched, total, partial = 0 } = view.result!.coverage;
  const half = partial > 0 ? ' Частичное совпадение считаем за половину.' : '';
  return `Процент показывает, сколько требований вакансии есть в вашем опыте: ${matched}\u00a0из\u00a0${total} дают ${percent}\u00a0%.${half} Пожелания «будет плюсом» процент не снижают.`;
}

const OPENING = {
  hi: 'Стоит откликаться',
  good: 'Стоит откликаться',
  mid: 'Можно откликаться с оговоркой',
  low: 'Скорее не стоит',
} as const;

/** Первое требование, которого в опыте нет: о нём спрашивают и к нему готовятся. */
export function gapLine(view: VacancyFitView | undefined): ReqLine | undefined {
  return countedLines(view).find((line) => line.kind === 'no');
}

/** Совет под заголовком: решение, самое сильное совпадение и к чему готовиться. */
export function adviceText(view: VacancyFitView): string {
  const percent = vacancyFitPercent(view) ?? 0;
  const opening = OPENING[vacancyFitTier(percent)];
  const lines = countedLines(view);
  const strongest = lines.find((line) => line.kind === 'yes');
  const head = strongest
    ? `${opening}: сильнее всего совпадает «${strongest.text}».`
    : `${opening}.`;
  const weak = gapLine(view) ?? lines.find((line) => line.kind === 'part');
  return weak ? `${head} Спросят про «${weak.text}».` : head;
}

/** Совет ИИ-консультанта «с оговоркой» (40–59 %); иначе `null`. */
export function caveatText(view: VacancyFitView): string | null {
  const percent = vacancyFitPercent(view);
  if (percent === null || vacancyFitTier(percent) !== 'mid') return null;
  const weak = gapLine(view) ?? countedLines(view).find((line) => line.kind === 'part');
  return weak
    ? `Не всё есть в опыте: «${weak.text}». Напишите в письме, как быстро осваивали новое.`
    : null;
}

/** «В вакансии 2 требования. Сравните текст с опытом сами.» */
export function fewText(view: VacancyFitView | undefined, phone = false): string {
  const count = fitRows(view).length;
  const head =
    count > 0
      ? `В вакансии ${count} ${pluralRu(count, 'требование', 'требования', 'требований')}. `
      : '';
  // Макет 390 оставляет только число требований.
  return phone && head ? head.trim() : `${head}Сравните текст с опытом сами.`;
}
