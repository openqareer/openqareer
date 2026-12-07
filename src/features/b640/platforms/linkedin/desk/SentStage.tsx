import { useState } from 'react';
import type { LinkedinJournalPage } from '../../../../../../shared/b640LinkedinJournal';
import { Icon, Link } from '../../../kit';
import { buildNodePath } from '../../../routes';
import { givenNameDative, journalRow, journalTotals, monthTitle } from '../../journal/journalModel';
import type { Journal } from '../../journal/useJournal';
import { DeskError, DeskWait } from './DeskPage';

export function sentSummary(page: LinkedinJournalPage | null): string {
  const last = page?.events[0];
  return last ? `Последний: ${journalRow(last).title}` : '';
}

function Events({
  journal,
  page,
}: {
  readonly journal: Journal;
  readonly page: LinkedinJournalPage;
}) {
  const [failed, setFailed] = useState(false);
  const more = () => {
    setFailed(false);
    journal.loadMore().catch(() => setFailed(true));
  };
  return (
    <>
      <ul className="b6-rows li2-card">
        {page.events.map((event) => {
          const row = journalRow(event);
          const contact = event.kind === 'replied' ? event.contact : null;
          return (
            <li className="b6-row" key={row.id}>
              <div className="b6-rt">
                <b>{row.title}</b>
                {row.sub ? <span className="s num">{row.sub}</span> : null}
                {contact ? (
                  <Link
                    className="btn is-line b6-wp"
                    to={`${buildNodePath('a02')}#write-${contact.id}`}
                  >
                    <Icon name="send" />
                    {`Написать ${givenNameDative(contact.name)}`}
                  </Link>
                ) : null}
              </div>
              <span className={row.tag.ok ? 'li2-pill' : 'li2-pill is-off'}>{row.tag.text}</span>
            </li>
          );
        })}
      </ul>
      {failed ? <DeskError text="Не удалось загрузить ещё" onRetry={more} /> : null}
      {page.events.length < page.total ? (
        <button className="btn is-quiet" type="button" onClick={more}>
          Показать ещё
        </button>
      ) : null}
    </>
  );
}

/** «Отправленные»: журнал своих публикаций и ответов, итоги месяца. */
export function SentStage({ journal }: { readonly journal: Journal }) {
  const { data } = journal;
  if (data.state === 'loading') return <DeskWait text="Загружаем журнал…" />;
  if (data.state === 'error')
    return <DeskError text="Не удалось загрузить журнал" onRetry={journal.retry} />;
  const { page } = data;
  if (!page.events.length)
    return (
      <div className="b6-empty" role="status">
        <p>Событий LinkedIn пока нет</p>
      </div>
    );
  return (
    <>
      <Events journal={journal} page={page} />
      <h3 className="b6-h3">{monthTitle(page.month)}</h3>
      <dl className="b6-kv">
        {journalTotals(page.month).map((item) => (
          <div key={item.id}>
            <dt>{item.label}</dt>
            <dd className="num">{item.value}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}
