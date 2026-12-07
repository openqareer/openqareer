import { TARGET_PROFESSION_MAX_LENGTH } from '../../../../shared/candidateStatus';
import type { StatusChoice } from './statusChoice';

interface Props {
  readonly choice: StatusChoice;
  readonly onPick: (choice: StatusChoice) => void;
}

export function ProfessionField({ choice, onPick }: Props) {
  if (choice.status !== 'changing_profession') return null;
  return (
    <div className="pf-f">
      <label htmlFor="st-profession">Новая профессия</label>
      <input
        id="st-profession"
        type="text"
        value={choice.targetProfession}
        maxLength={TARGET_PROFESSION_MAX_LENGTH}
        placeholder="Например: продакт-менеджер"
        onChange={(event) => onPick({ ...choice, targetProfession: event.target.value })}
      />
    </div>
  );
}
