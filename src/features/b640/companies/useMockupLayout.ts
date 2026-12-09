import { useNarrowScreen } from '../career/useNarrowScreen';
import { useWideList } from '../vacancies/list/useWideList';

/** Состав макета v2: широкий экран и телефон (B821); между ними — прежняя узкая раскладка. */
export function useMockupLayout(): boolean {
  const wide = useWideList();
  const phone = useNarrowScreen();
  return wide || phone;
}
