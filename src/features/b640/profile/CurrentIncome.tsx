import { useCallback, useState } from 'react';
import { apiErrorMessage } from '../../coach/apiClient';
import { Icon } from '../kit';
import { useLoad } from '../today/useLoad';
import { getIncome, incomeAmount, saveIncome } from './profileExtrasApi';

const RUBLES = new Intl.NumberFormat('ru-RU');

/**
 * «Доход сейчас» на 390 — поле формы нынешнего места (на обзоре по макету B821 его нет).
 * Сохраняется вместе с местом; «Ожидания» уходят на сервер без изменений.
 */
export function useCurrentIncome(enabled: boolean) {
  const read = useCallback(
    (signal: AbortSignal) => (enabled ? getIncome(signal) : Promise.resolve(null)),
    [enabled],
  );
  const load = useLoad(read);
  const stored = load.state === 'ready' ? load.data : null;
  const [typed, setTyped] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const initial = stored && stored.current !== null ? RUBLES.format(stored.current) : '';

  function change(value: string) {
    setTyped(value);
    setInvalid(false);
    setError(null);
  }

  /** `false` — место пока не сохраняем: в поле не число или доход не записался. */
  async function commit(): Promise<boolean> {
    if (!stored || typed === null) return true;
    const amount = incomeAmount(typed);
    if (amount === 'invalid') {
      setInvalid(true);
      return false;
    }
    if (amount === stored.current) return true;
    setBusy(true);
    try {
      await saveIncome({ current: amount, expected: stored.expected });
      return true;
    } catch (reason) {
      setError(apiErrorMessage(reason, 'Не удалось сохранить. Нажмите ещё раз.'));
      return false;
    } finally {
      setBusy(false);
    }
  }

  return { shown: stored !== null, value: typed ?? initial, invalid, busy, error, change, commit };
}

export function IncomeField({ income }: { readonly income: ReturnType<typeof useCurrentIncome> }) {
  if (!income.shown) return null;
  return (
    <div className="pf-f">
      <label htmlFor="inc-now">Доход сейчас, ₽ в месяц на руки</label>
      <input
        id="inc-now"
        type="text"
        inputMode="numeric"
        autoComplete="off"
        value={income.value}
        aria-invalid={income.invalid || undefined}
        aria-describedby={income.invalid ? 'inc-now-e' : undefined}
        onChange={(event) => income.change(event.target.value)}
      />
      {income.invalid ? (
        <small className="is-err" id="inc-now-e">
          <Icon name="warn" />
          Только число
        </small>
      ) : null}
    </div>
  );
}
