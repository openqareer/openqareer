import type { B640CompanyPerson } from '../../../../../../shared/b640Companies';
import { Icon, Link } from '../../../kit';
import type { CardData } from '../useCardData';

const PLATFORM_MEMBER = 'Участник openqareer';

/** «Денис Лавров» → «ДЛ». */
export function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/u)
    .slice(0, 2)
    .map((word) => word.charAt(0).toLocaleUpperCase('ru'))
    .join('');
}

function PersonRow({ person }: { readonly person: B640CompanyPerson }) {
  const name = person.platformMember ? PLATFORM_MEMBER : (person.name ?? 'Без имени');
  const sub = [person.roleTitle, person.evidence].filter(Boolean).join(', ');
  return (
    <li>
      <span className="vc2-avatar" aria-hidden="true">
        {person.platformMember ? <Icon name="user" /> : initials(name)}
      </span>
      <span className="vc2-grow">
        {name}
        <span className={person.circle === 1 ? 'vc2-circ is-first' : 'vc2-circ'}>
          {person.circle} круг
        </span>
        {sub ? <span className="vc2-s">{sub}</span> : null}
      </span>
    </li>
  );
}

export interface CompanyCardProps {
  readonly item: NonNullable<CardData['item']>;
  readonly data: CardData;
  readonly companyPath: string | null;
}

/** Компания, «Кто нанимает» и «Мои связи в компании»: только то, что известно. */
export function CompanyCard({ item, data, companyPath }: CompanyCardProps) {
  const { recruiter } = data;
  const people = (data.people?.items ?? []).filter((person) => person.circle !== 3);
  const named = people.filter((person) => !person.platformMember).length;
  if (!companyPath && !recruiter) return null;
  const about = data.company?.company.industry || item.cluster.companyFeatures?.industry;
  return (
    <section className="vc2-card vc2-company" aria-labelledby="vc-company">
      <h2 id="vc-company">
        {companyPath ? (
          <Link to={companyPath}>{item.cluster.canonicalCompany}</Link>
        ) : (
          item.cluster.canonicalCompany
        )}
      </h2>
      {about ? <p className="vc2-sub">{about}</p> : null}
      {recruiter ? (
        <>
          <h3>Кто нанимает</h3>
          <ul className="vc2-people">
            <li>
              <span className="vc2-avatar" aria-hidden="true">
                {initials(recruiter.fullName)}
              </span>
              <span className="vc2-grow">
                {recruiter.fullName}
                <span className="vc2-s">{recruiter.roleTitle || 'Рекрутер этой вакансии'}</span>
              </span>
            </li>
          </ul>
        </>
      ) : null}
      {people.length > 0 ? (
        <>
          <h3>{named > 0 ? `Мои связи в компании · ${named}` : 'Мои связи в компании'}</h3>
          <ul className="vc2-people">
            {people.map((person) => (
              <PersonRow key={person.id} person={person} />
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}
