import type {
  CandidateBillingSummary,
  CandidateCurrentPlanId,
} from '../../shell/candidateBillingApi';
import { COMPARE_ROWS } from '../../site/tariffsPageContent';

/** Строка состава тарифа (макет B832 T1/T2). `none` — механика в тариф не входит. */
export interface TariffRow {
  readonly label: string;
  readonly value: string;
  readonly none?: boolean;
}

export interface TariffGridTier {
  readonly id: CandidateCurrentPlanId;
  readonly name: string;
  readonly lead: string;
  /** Цена в месяц, ₽. Утверждена владельцем 03.12.2026; сервер пока отдаёт старые (см. PR). */
  readonly priceRub: number;
  readonly rows: readonly TariffRow[];
}

const TIER_ORDER = ['free', 'basic', 'pro', 'max'] as const;

type CompareCells = readonly string[];

/** Пять главных лимитных строк карточки: подпись в кабинете → строка сетки лендинга. */
const LIMIT_ROWS: readonly (readonly [string, string])[] = [
  ['Отклики', 'Сопроводительное письмо и резюме под вакансию'],
  ['Автоотклики', 'Автоотклики'],
  ['Консультант', 'ИИ карьерный консультант'],
  ['Тренировки', 'Тренировки собеседований'],
  ['LinkedIn', 'Ведение аккаунта LinkedIn'],
];

function compareCells(label: string): CompareCells {
  for (const item of COMPARE_ROWS) {
    if ('cells' in item && item.label === label) return item.cells;
  }
  throw new Error(`COMPARE_ROWS: нет строки «${label}»`);
}

function cellRow(label: string, cell: string): TariffRow {
  if (cell === 'y') return { label, value: 'есть' };
  if (cell === 'n') return { label, value: 'нет', none: true };
  return { label, value: cell };
}

function rowsFor(index: number): readonly TariffRow[] {
  return LIMIT_ROWS.map(([label, source]) => cellRow(label, compareCells(source)[index] ?? 'n'));
}

/** Строки сетки лендинга, включённые во все четыре тарифа: «Входит в любой тариф». */
export const COMMON_FEATURES: readonly string[] = COMPARE_ROWS.flatMap((item) =>
  'cells' in item &&
  item.cells.length === TIER_ORDER.length &&
  item.cells.every((cell) => cell === 'y')
    ? [item.label]
    : [],
);

const NUMBER = new Intl.NumberFormat('ru-RU');

export function tierPrice(tier: Pick<TariffGridTier, 'priceRub'>): string {
  return `${NUMBER.format(tier.priceRub)} ₽`;
}

/**
 * Состав тарифов по спецификации сетки от 03.12.2026. Числа — стартовые гипотезы владельца;
 * цены тоже здесь, в одном месте.
 */
export const TARIFF_GRID: readonly TariffGridTier[] = [
  {
    id: 'free',
    priceRub: 0,
    name: 'Free',
    lead: 'Находит вакансии по одной роли',
    rows: rowsFor(0),
  },
  {
    id: 'basic',
    priceRub: 990,
    name: 'Standard',
    lead: 'Подбирает по трём ролям, готовит отклики, тренирует интервью',
    rows: rowsFor(1),
  },
  {
    id: 'pro',
    priceRub: 2400,
    name: 'Pro',
    lead: 'Работает по всем ролям, больше откликов и тренировок',
    rows: rowsFor(2),
  },
  {
    id: 'max',
    priceRub: 5900,
    name: 'Max',
    lead: 'Без лимитов и автоотклики (скоро)',
    rows: rowsFor(3),
  },
];

export const TARIFF_TITLE = 'Сколько работы openqareer берёт на себя';

export const TARIFF_NOTE =
  'Диалог — один разговор с консультантом. Он идёт, пока вы не начнёте новый, не смените раздел или не замолчите на полчаса.';

const DAY_MONTH = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long' });

function day(iso: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : DAY_MONTH.format(date);
}

/**
 * Строка под текущим платным тарифом. Free и чужие тарифы её не получают;
 * без автопродления продление не обещаем.
 */
export function renewNote(summary: CandidateBillingSummary): string | null {
  const { subscription, currentPlan } = summary;
  if (currentPlan === 'free' || !subscription) return null;
  if (subscription.status !== 'active') return null;
  const tier = TARIFF_GRID.find((item) => item.id === currentPlan);
  const price = tier ? tierPrice(tier) : null;
  const next = subscription.autoRenew ? day(subscription.nextChargeAt) : null;
  if (next && price) return `Продлится ${next}, ${price}.`;
  const until = day(subscription.currentPeriodEndsAt);
  return until ? `Действует до ${until}.` : null;
}
