import { Link } from '../../kit';
import { buildNodePath } from '../../routes';
import type { SavedBeyondPool } from './savedBeyondPool';

/** Снятые с площадки сохранённые: название, работодатель и слова «Вакансия закрыта». */
export function SavedClosed({ rows }: { readonly rows: readonly SavedBeyondPool[] }) {
  if (rows.length === 0) return null;
  return (
    <ul className="rows sv-closed" aria-label="Закрытые сохранённые вакансии">
      {rows.map(({ id, application }) => (
        <li className="row" key={application.id}>
          <div>
            <Link className="row-title" to={buildNodePath('v04', { vacancyId: id })}>
              {application.vacancy?.title ?? 'Вакансия'}
            </Link>
            <div className="s">
              {[application.vacancy?.company, 'Вакансия закрыта'].filter(Boolean).join(' · ')}
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}
