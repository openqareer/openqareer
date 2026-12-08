import { useContext } from 'react';
import { useIsMobile } from '../../kit';
import { WideApplyView } from '../inlineApply';

/**
 * Состояния окна отклика (g06z) одни и те же на 390 и на странице v2 от 768 px:
 * подписи и порядок действий берутся оттуда.
 */
export function useStateCopy(): boolean {
  const mobile = useIsMobile();
  return useContext(WideApplyView) !== null || mobile;
}
