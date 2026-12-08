import { useState } from 'react';
import { Button, Link, StatusLine } from '../../kit';
import { buildNodePath } from '../../routes';
import { dayMonth, findingsWord } from '../footprintModel';
import { checksStatus } from '../removalModel';
import { useRevokeConsent } from '../SummaryView';
import type { FootprintData } from '../useFootprint';
import { repeatIds, useStartSearch } from '../useStartSearch';
import { searchedBy } from './requestsModel';

function Entry({
  title,
  sub,
  tag,
  tone = '',
}: {
  readonly title: string;
  readonly sub: string | null;
  readonly tag: string | null;
  readonly tone?: string;
}) {
  return (
    <li>
      <div className="fp-w-entry">
        <b>{title}</b>
        {tag ? <span className={`tag ${tone}`}>{tag}</span> : null}
      </div>
      {sub ? <span className="s">{sub}</span> : null}
    </li>
  );
}

function Entries({ data }: { readonly data: FootprintData }) {
  const { items, checkedAt } = data.summary;
  const resolved = items.filter((item) => item.resolved).length;
  const { requests, lastCheck } = checksStatus(items);
  const checked = dayMonth(checkedAt);
  const since = dayMonth(data.consentGrantedAt);
  return (
    <ul className="fp-w-entries">
      {requests.map((request) => (
        <Entry
          key={request.id}
          title={request.title}
          sub={`Жалоба отправлена ${request.date}`}
          tag="на рассмотрении"
          tone="wn"
        />
      ))}
      {items
        .filter((item) => item.removal?.result === 'removed')
        .map((item) => (
          <Entry
            key={item.id}
            title={item.title}
            sub={dayMonth(item.removal?.checkedAt ?? null)}
            tag="удалено"
            tone="ok"
          />
        ))}
      {checked ? (
        <Entry
          title="Последняя проверка"
          sub={[`${findingsWord(items.length)}, разобрано ${resolved}`, lastCheck]
            .filter(Boolean)
            .join(' · ')}
          tag={checked}
        />
      ) : null}
      <Entry
        title="Ищем только с вашего согласия"
        sub={searchedBy(data.plan, data.audit?.selectedQueryIds ?? [])}
        tag={since ? `дано ${since}` : null}
        tone="ok"
      />
    </ul>
  );
}

/** Фокус не теряется, когда кнопка под ним сменилась вопросом и обратно. */
const takeFocus = (button: HTMLButtonElement | null) => button?.focus();

interface RevokeAskProps {
  readonly consent: ReturnType<typeof useRevokeConsent>;
  readonly onKeep: () => void;
}

function RevokeAsk({ consent, onKeep }: RevokeAskProps) {
  return (
    <div className="fp-w-ask" role="group" aria-label="Отозвать согласие?">
      <p>
        <b>Отозвать согласие?</b> Проверки и находки удалятся.
      </p>
      {consent.error ? <StatusLine state="err" text="Не удалось отозвать. Повторите." /> : null}
      <div className="fp-w-acts">
        <Button variant="danger" busy={consent.busy} onClick={() => void consent.revoke()}>
          Отозвать
        </Button>
        <button className="btn is-quiet" type="button" ref={takeFocus} onClick={onKeep}>
          Оставить
        </button>
      </div>
    </div>
  );
}

/** «Проверки и запросы»: жалобы, прошлая проверка и согласие; «Отозвать» спрашивает на месте. */
export function RequestsCard({
  data,
  reload,
}: {
  readonly data: FootprintData;
  readonly reload: () => void;
}) {
  const repeat = useStartSearch(data, reload);
  const consent = useRevokeConsent(reload);
  // null — вопрос ещё не открывали: фокус при загрузке не трогаем.
  const [asking, setAsking] = useState<boolean | null>(null);
  return (
    <section className="fp-card" aria-labelledby="fp-w-req">
      <div className="fp-w-h is-line">
        <h2 id="fp-w-req">Проверки и запросы</h2>
      </div>
      <Entries data={data} />
      {repeat.error ? <StatusLine state="err" text={repeat.error} /> : null}
      {asking ? (
        <RevokeAsk consent={consent} onKeep={() => setAsking(false)} />
      ) : (
        <div className="fp-w-acts">
          <Button busy={repeat.busy} onClick={() => void repeat.start(repeatIds(data))}>
            Проверить снова
          </Button>
          <Link className="btn is-quiet" to={buildNodePath('p04')}>
            Добавить опыт
          </Link>
          <button
            className="btn is-quiet is-danger-text"
            type="button"
            ref={asking === false ? takeFocus : undefined}
            onClick={() => setAsking(true)}
          >
            Отозвать согласие
          </button>
        </div>
      )}
    </section>
  );
}
