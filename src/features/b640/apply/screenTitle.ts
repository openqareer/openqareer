import type { ApplyStep } from './model/applyModel';

interface TitleAt {
  readonly mobile: boolean;
  readonly quota: boolean;
  readonly shown: ApplyStep;
  readonly source: string | null;
}

/** Заголовок окна: на 390 (g06) — куда уходит отклик, шире — открытый шаг. */
export function screenTitle(at: TitleAt): { readonly title?: string } {
  if (at.mobile && !at.quota) return { title: at.source === 'hh.ru' ? 'Через hh.ru' : 'Отклик' };
  if (at.shown === 'letter' && !at.quota) return {};
  return { title: at.shown === 'resume' && !at.quota ? 'Резюме' : 'Отклик' };
}
