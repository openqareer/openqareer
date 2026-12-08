import { createContext } from 'react';

/** Окно отклика одной страницей: письмо и анкета стоят на странице, а не шагами. */
export const InlineApply = createContext(false);

/** Страница отклика от 768 px (макет v2 apply.html): куда уходит отклик. */
export type WideApplyKind = 'hh' | 'site';
export const WideApplyView = createContext<WideApplyKind | null>(null);
