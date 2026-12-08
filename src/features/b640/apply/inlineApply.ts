import { createContext, useContext } from 'react';

/** Окно отклика одной страницей: письмо и анкета стоят на странице, а не шагами. */
export const InlineApply = createContext(false);

/** Страница отклика от 768 px (макет v2 apply.html): куда уходит отклик. */
export type WideApplyKind = 'hh' | 'site';
export const WideApplyView = createContext<WideApplyKind | null>(null);

/** Отклик одной страницей на любой ширине (макет v2 apply.html), а не отдельный шаг или лист. */
export function useOnePage(): boolean {
  const inline = useContext(InlineApply);
  const wide = useContext(WideApplyView);
  return inline || wide !== null;
}
