import type { ReactNode } from 'react';
import { Icon, Link } from '../kit';
import { pluralRu } from '../../../../shared/pluralRu';
import { SkillAdd } from './SkillAdd';
import { SkillItem } from './SkillItem';
import {
  LANGUAGE_SCALE_STEPS,
  splitVisible,
  type LanguageRow,
  type RecordRow,
} from './profileModel';

const RECORDS_VISIBLE = 3;

interface SectionProps {
  readonly id: string;
  readonly title: string;
  /** Число записей или итог справа от заголовка. */
  readonly count?: string;
  readonly open?: boolean;
  readonly children: ReactNode;
}

/** Раздел профиля: сворачиваемый блок с заголовком и числом записей. */
export function ProfileSection({ id, title, count, open = false, children }: SectionProps) {
  return (
    <details className="psec" open={open} id={id}>
      <summary>
        <h2 id={`${id}-t`}>{title}</h2>
        {count ? <span className="psec-n num">{count}</span> : null}
        <Icon name="down" className="psec-chev" />
      </summary>
      <div className="psec-body">{children}</div>
    </details>
  );
}

function Records({ rows }: { readonly rows: readonly RecordRow[] }) {
  return (
    <ul className="psec-list">
      {rows.map((row) => (
        <li className="rec prec" key={row.id}>
          <span className="rec-text">
            <b>{row.title}</b>
            {row.sub ? <small>{row.sub}</small> : null}
          </span>
          {row.href ? (
            <Link className="row-act" to={row.href} aria-label={`Править: ${row.title}`}>
              <Icon name="edit" />
            </Link>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

/** Список записей раздела: три на виду, остальные — под «Ещё N». */
export function RecordList({ rows }: { readonly rows: readonly RecordRow[] }) {
  const { shown, rest } = splitVisible(rows, RECORDS_VISIBLE);
  return (
    <>
      <Records rows={shown} />
      {rest.length > 0 ? (
        <details className="more-n">
          <summary>
            <Icon name="down" />
            {`Ещё ${pluralRu(rest.length, ['запись', 'записи', 'записей'])}`}
          </summary>
          <Records rows={rest} />
        </details>
      ) : null}
    </>
  );
}

export function SkillChips({ names }: { readonly names: readonly string[] }) {
  return (
    <ul className="skill-chips">
      {names.map((name) => (
        <SkillItem key={name} name={name} />
      ))}
      <li>
        <SkillAdd />
      </li>
    </ul>
  );
}

export function LanguageList({ rows }: { readonly rows: readonly LanguageRow[] }) {
  return (
    <ul className="lang-list">
      {rows.map((row) => (
        <li className="lang-row" key={row.id}>
          <b>{row.name}</b>
          {row.level ? (
            <>
              <span className="lang-scale" role="img" aria-label={`Уровень: ${row.level}`}>
                {Array.from({ length: LANGUAGE_SCALE_STEPS }, (_, index) => (
                  <i className={index < row.filled ? 'on' : undefined} key={index} />
                ))}
              </span>
              <span className="lang-lv num">{row.level}</span>
            </>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
