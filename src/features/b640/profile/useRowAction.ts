import { useState } from 'react';
import { apiErrorMessage, CoachApiError } from '../../coach/apiClient';
import { revertProfileHistoryEntry } from '../../resume/profileHistoryApi';
import { reapplyChange } from './profileExtrasApi';
import type { HistoryRow } from './historyModel';

type RevertState = 'idle' | 'busy' | { readonly error: string };

/** «Отменить» и «Вернуть» у правки: ожидание на кнопке, отказ — строкой в правке. */
export function useRowAction(row: HistoryRow, onChanged: (id: string) => void) {
  const [state, setState] = useState<RevertState>('idle');

  async function run(action: (id: string) => Promise<void>, settled: string, fallback: string) {
    setState('busy');
    try {
      await action(row.id);
      setState('idle');
      onChanged(row.id);
    } catch (reason) {
      // Уже сделано в другой вкладке: показываем как есть на сервере.
      if (reason instanceof CoachApiError && reason.code === settled) {
        setState('idle');
        onChanged(row.id);
        return;
      }
      setState({ error: apiErrorMessage(reason, fallback) });
    }
  }

  const revert = () =>
    void run(
      revertProfileHistoryEntry,
      'profile_change_already_reverted',
      'Не удалось отменить правку.',
    );
  const reapply = () =>
    void run(reapplyChange, 'profile_change_not_reverted', 'Не удалось вернуть правку.');
  return { state, revert, reapply };
}
