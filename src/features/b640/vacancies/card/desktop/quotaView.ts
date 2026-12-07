import type { B640ApplicationQuota } from '../../../../../../shared/b640Vacancies';
import { pluralRu } from '../../format';

export type QuotaView =
  | { readonly kind: 'left'; readonly text: string }
  | { readonly kind: 'out'; readonly title: string; readonly text: string };

const MONTH = new Intl.DateTimeFormat('ru-RU', { month: 'long', timeZone: 'Europe/Moscow' });
const DAY = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'long',
  timeZone: 'Europe/Moscow',
});
const DAY_MS = 86_400_000;

/** Остаток откликов макета: «Осталось 18 откликов в этом месяце» или «Отклики на декабрь закончились». */
export function quotaView(quota: B640ApplicationQuota | null): QuotaView | null {
  if (!quota || quota.limit === null || quota.remaining === null) return null;
  const left = Math.max(quota.remaining, 0);
  if (left > 0) {
    const word = pluralRu(left, 'отклик', 'отклика', 'откликов');
    return { kind: 'left', text: `Осталось ${left} ${word} в этом месяце` };
  }
  const renews = quota.renewsAt ? new Date(quota.renewsAt) : null;
  const valid = renews && !Number.isNaN(renews.getTime()) ? renews : null;
  const month = valid ? ` на ${MONTH.format(new Date(valid.getTime() - DAY_MS))}` : '';
  const next = valid ? `Новые появятся ${DAY.format(valid)}. ` : '';
  return {
    kind: 'out',
    title: `Отклики${month} закончились`,
    text: `${next}На тарифе выше откликов больше.`,
  };
}
