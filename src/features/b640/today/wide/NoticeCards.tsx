import { pluralRu } from '../../../../../shared/pluralRu';
import type { TodayNextInterview } from '../../../today/todayApi';
import { Icon, Link } from '../../kit';
import { buildNodePath } from '../../routes';
import type { AfterInterview } from '../afterInterviewModel';
import type { ResponseEvent } from '../responseEventsModel';
import { CalmCard, Go } from './cards';
import type { OfferNotice } from './wideModel';

/** События дня над главным делом: отклик не дошёл, прошло интервью, пришёл оффер. */

export function FailedCard({ event }: { readonly event: ResponseEvent }) {
  return (
    <section className="td-card">
      <p className="td-err">
        <Icon name="warn" />
        <span>
          Отклик {event.employer ? `в «${event.employer}»` : `на «${event.role}»`} не дошёл.
        </span>
      </p>
      <div className="td-calm-acts td-stack">
        <Go kind="line" to={event.action.path} label={event.action.label} />
        <Go to={event.openPath} label="Открыть отклик" />
      </div>
    </section>
  );
}

function interviewDay(at: string): string {
  return new Date(at).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
}

function AfterFacts({
  waiting,
  next,
}: {
  readonly waiting: number;
  readonly next: TodayNextInterview | null;
}) {
  if (waiting === 0 && !next) return null;
  return (
    <p className="td-sub td-after-facts">
      {waiting > 0 ? (
        <span>Ещё {pluralRu(waiting, ['отклик ждёт', 'отклика ждут', 'откликов ждут'])} вас</span>
      ) : null}
      {next ? (
        <span>
          Ближайшее интервью {interviewDay(next.at)}, «{next.company ?? next.title}»
        </span>
      ) : null}
    </p>
  );
}

export function DebriefCard({
  data,
  next,
}: {
  readonly data: AfterInterview;
  readonly next: TodayNextInterview | null;
}) {
  const responseId = data.responseId;
  return (
    <section className="td-card td-calm">
      <b className="td-title">
        Как прошло интервью {data.employer ? `с «${data.employer}»` : `по «${data.role}»`}?
      </b>
      <p className="td-sub">Разберём ответы и подготовим письмо после встречи.</p>
      <div className="td-ways" role="group" aria-label="Как разобрать интервью">
        <Link className="td-way" to={buildNodePath('i04c', { responseId })}>
          <Icon name="upload" />
          Загрузить запись
        </Link>
        <Link className="td-way" to={`${buildNodePath('i04', { responseId })}#own`}>
          <Icon name="chat" />
          Своими словами
        </Link>
      </div>
      <p className="td-app">
        <Link className="btn is-quiet" to={buildNodePath('i04b', { responseId })}>
          <Icon name="download" />
          Записать в приложении
        </Link>
      </p>
      <AfterFacts waiting={data.waiting} next={next} />
    </section>
  );
}

export function OfferCard({ offer }: { readonly offer: OfferNotice }) {
  return (
    <CalmCard
      title={`«${offer.company}» прислала оффер`}
      text="Сравните условия с вашими ожиданиями и другими офферами."
    >
      <Go kind="line" to={offer.path} label="Открыть оффер" />
    </CalmCard>
  );
}
