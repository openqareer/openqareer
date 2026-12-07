import { useState, type FormEvent } from 'react';
import { Icon } from '../kit';
import { incomeAmount, saveIncome, type ProfileIncome } from './profileExtrasApi';

const RUBLES = new Intl.NumberFormat('ru-RU');

interface EditorProps {
  readonly income: ProfileIncome;
  readonly onClose: () => void;
  readonly onSaved: (income: ProfileIncome) => void;
}

interface FieldProps {
  readonly value: string;
  readonly invalid: boolean;
  readonly onChange: (value: string) => void;
}

function IncomeField({ value, invalid, onChange }: FieldProps) {
  return (
    <>
      <div className="field">
        <label htmlFor="mx-inc">Доход сейчас, ₽ в месяц</label>
        <input
          className="input"
          id="mx-inc"
          inputMode="numeric"
          autoComplete="off"
          value={value}
          aria-invalid={invalid || undefined}
          onChange={(event) => onChange(event.target.value)}
        />
      </div>
      <p className="mx-note">Видите только вы.</p>
    </>
  );
}

/** Правка на месте. Ожидания здесь не правятся и уходят на сервер без изменений. */
function IncomeEditor({ income, onClose, onSaved }: EditorProps) {
  const [value, setValue] = useState(income.current === null ? '' : RUBLES.format(income.current));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const amount = incomeAmount(value);
    if (amount === 'invalid') {
      setError('Только число');
      return;
    }
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      onSaved(await saveIncome({ current: amount, expected: income.expected }));
    } catch {
      setError('Не удалось сохранить. Нажмите ещё раз.');
      setBusy(false);
    }
  }

  return (
    <form className="mx-edit" noValidate onSubmit={(event) => void submit(event)}>
      <IncomeField value={value} invalid={error !== null} onChange={setValue} />
      {error ? (
        <p className="err" role="alert">
          <Icon name="warn" />
          {error}
        </p>
      ) : null}
      <div className="form-act">
        <button type="submit" className="btn is-line" disabled={busy}>
          Сохранить
        </button>
        <button type="button" className="btn is-quiet" onClick={onClose}>
          Отмена
        </button>
      </div>
    </form>
  );
}

/** «Доход сейчас» у нынешнего места работы: видит только кандидат. */
export function DesktopIncome({ initial }: { readonly initial: ProfileIncome }) {
  const [income, setIncome] = useState(initial);
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <IncomeEditor
        income={income}
        onClose={() => setEditing(false)}
        onSaved={(next) => {
          setIncome(next);
          setEditing(false);
        }}
      />
    );
  }
  return (
    <div className="inc">
      <span>Доход сейчас</span>
      <b>{income.current === null ? 'Не указано' : `${RUBLES.format(income.current)} ₽ в месяц`}</b>
      <span>видно только вам</span>
      <button type="button" className="btn is-quiet" onClick={() => setEditing(true)}>
        Изменить
      </button>
    </div>
  );
}
