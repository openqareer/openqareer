import { useState } from 'react';
import { setConnectionImportProfile } from './importProfileApi';
import { ErrorLine } from './parts';

const LABEL = {
  hh: 'Импортировать данные из резюме',
  linkedin: 'Импортировать данные из профиля',
} as const;

interface ConnectionImportToggleProps {
  readonly platform: keyof typeof LABEL;
  readonly enabled?: boolean;
}

/** g34: переключатель в строке подключённой площадки; не сохранилось — значение возвращается. */
export function ConnectionImportToggle({ platform, enabled = true }: ConnectionImportToggleProps) {
  const [checked, setChecked] = useState(enabled);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function save(next: boolean) {
    setChecked(next);
    setBusy(true);
    setFailed(false);
    try {
      await setConnectionImportProfile(platform, next);
    } catch {
      setChecked(!next);
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <label className="cn-imp">
        <input
          className="sw"
          type="checkbox"
          role="switch"
          checked={checked}
          disabled={busy}
          onChange={(event) => void save(event.currentTarget.checked)}
        />
        {LABEL[platform]}
      </label>
      {failed ? <ErrorLine text="Не сохранилось" /> : null}
    </>
  );
}
