import { useState } from 'react';
import { formatCompensationCompact } from '../../vacancies/vacancyCompensation';
import type { ApplyHead } from './model/applyModel';

interface ApplyHeroProps {
  readonly head: Pick<ApplyHead, 'title' | 'company' | 'source'>;
  readonly salary?: Parameters<typeof formatCompensationCompact>[0];
  /** Текст вакансии есть на странице: его можно открыть здесь же. */
  readonly withText: boolean;
}

const hasAmount = (salary: ApplyHeroProps['salary']) =>
  Boolean(salary && (salary.from !== undefined || salary.to !== undefined));

/** g06 на 390: куда идёт отклик, на какую роль, за сколько и текст вакансии. */
export function ApplyHero({ head, salary, withText }: ApplyHeroProps) {
  const [textOpen, setTextOpen] = useState(false);
  const money = hasAmount(salary) ? formatCompensationCompact(salary) : head.source;
  return (
    <header className="ap-hero">
      <h2>{head.company ? `Отклик в ${head.company}` : 'Отклик'}</h2>
      <p>
        {[head.title, money].filter(Boolean).join(' · ')}
        {withText ? (
          <>
            {' · '}
            <button
              type="button"
              className="ap-hero-text"
              aria-expanded={textOpen}
              onClick={() => setTextOpen(!textOpen)}
            >
              Текст вакансии
            </button>
          </>
        ) : null}
      </p>
    </header>
  );
}
