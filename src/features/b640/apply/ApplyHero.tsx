import { useState } from 'react';
import { Link } from '../kit';
import { buildNodePath } from '../routes';
import type { ApplyHead } from './model/applyModel';

interface ApplyHeroProps {
  readonly head: Pick<ApplyHead, 'title' | 'company' | 'source'>;
  /** Текст вакансии есть на этом шаге: его можно открыть здесь же. */
  readonly withText: boolean;
  readonly applicationId: string | null;
}

/** g06 на 390: куда идёт отклик, на какую роль, текст вакансии и сам отклик. */
export function ApplyHero({ head, withText, applicationId }: ApplyHeroProps) {
  const [textOpen, setTextOpen] = useState(false);
  return (
    <header className="ap-hero">
      <h2>{head.company ? `Отклик в ${head.company}` : 'Отклик'}</h2>
      <p>{[head.title, head.source].filter(Boolean).join(' · ')}</p>
      <div className="ap-hero-acts">
        {withText ? (
          <button type="button" aria-expanded={textOpen} onClick={() => setTextOpen(!textOpen)}>
            Текст вакансии
          </button>
        ) : null}
        {applicationId ? (
          <Link to={buildNodePath('o01c', { responseId: applicationId })}>Открыть отклик</Link>
        ) : null}
      </div>
    </header>
  );
}
