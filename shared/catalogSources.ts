/** CPO 26.10: живые источники каталога для фильтра «Источники» — все, а не только реестр. */
export interface CatalogSourceEntry {
  readonly sourceId: string;
  readonly name: string;
  readonly category?: string;
  /** Живые записи источника в пуле. */
  readonly count: number;
}

const WORD_CASE: Readonly<Record<string, string>> = {
  hh: 'hh.ru',
  hn: 'HN',
  yc: 'YC',
  api: 'API',
};

function titleWords(slug: string): string {
  return slug
    .split('-')
    .filter(Boolean)
    .map((word) => WORD_CASE[word] ?? `${word.charAt(0).toUpperCase()}${word.slice(1)}`)
    .join(' ');
}

const ATS_NAMES: Readonly<Record<string, string>> = {
  greenhouse: 'Greenhouse',
  ashby: 'Ashby',
  lever: 'Lever',
  workday: 'Workday',
  smartrecruiters: 'SmartRecruiters',
  recruitee: 'Recruitee',
};

const ATS_ID = /^ats-([a-z]+)-(.+)$/u;
const TELEGRAM_ID = /^src-tg-(.+)$/u;
const ATS_CATEGORY = 'ATS компаний';
const TELEGRAM_CATEGORY = 'Telegram каналы';

/** Категория без имени: свод по десяткам тысяч источников не строит имена (B761). */
export function catalogSourceCategory(sourceId: string): string | undefined {
  if (ATS_ID.test(sourceId)) return ATS_CATEGORY;
  return TELEGRAM_ID.test(sourceId) ? TELEGRAM_CATEGORY : undefined;
}

/** «ats-greenhouse-stripe» → «Stripe · Greenhouse», «src-tg-react» → «Telegram: react». */
export function catalogSourceView(sourceId: string, count: number): CatalogSourceEntry {
  const ats = ATS_ID.exec(sourceId);
  if (ats) {
    const platform = ATS_NAMES[ats[1]!] ?? titleWords(ats[1]!);
    return {
      sourceId,
      name: `${titleWords(ats[2]!)} · ${platform}`,
      category: ATS_CATEGORY,
      count,
    };
  }
  const telegram = TELEGRAM_ID.exec(sourceId);
  if (telegram)
    return { sourceId, name: `Telegram: ${telegram[1]}`, category: TELEGRAM_CATEGORY, count };
  return { sourceId, name: titleWords(sourceId.replace(/^src-/u, '')), count };
}
