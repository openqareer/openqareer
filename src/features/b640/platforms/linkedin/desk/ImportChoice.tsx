import { useEffect, useState } from 'react';
import { getAppPreferences, saveAppPreferences } from '../../../account/appPreferencesApi';
import { DeskError } from './DeskPage';

/** Выбор до подключения: сервер переносит его в подключение при первом импорте. */
function useImportChoice() {
  const [choice, setChoice] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<boolean | null>(null);

  useEffect(() => {
    let live = true;
    getAppPreferences().then(
      (prefs) => {
        if (live) setChoice((current) => current ?? prefs.linkedinImportProfile);
      },
      // Не прочиталось — остаётся значение по умолчанию, сервер хранит своё.
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, []);

  async function save(next: boolean) {
    setChoice(next);
    setBusy(true);
    setFailed(null);
    try {
      await saveAppPreferences({ linkedinImportProfile: next });
    } catch {
      setChoice(!next);
      setFailed(next);
    } finally {
      setBusy(false);
    }
  }

  return { checked: choice ?? true, busy, failed, save };
}

/** linkedin.html «Не подключён»: флажок над «Подключить». */
export function ImportChoice() {
  const { checked, busy, failed, save } = useImportChoice();
  return (
    <>
      <div className="check">
        <input
          id="off-imp-li"
          type="checkbox"
          checked={checked}
          disabled={busy}
          onChange={(event) => void save(event.currentTarget.checked)}
        />
        <label htmlFor="off-imp-li">Импортировать данные из профиля</label>
      </div>
      {failed === null ? null : (
        <DeskError text="Не сохранилось" onRetry={() => void save(failed)} />
      )}
    </>
  );
}
