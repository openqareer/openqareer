import { Fragment, useState } from 'react';
import type { FootprintRiskItem, FootprintRiskSummary } from '../../../../shared/footprintRisk';
import { Button, Icon, InfoTip, Link, PagedList, StatusLine, useIsMobile } from '../kit';
import { buildNodePath, type B640Node } from '../routes';
import { FindingRow } from './FindingRow';
import { revokeAccountCapabilityConsent } from './footprintApi';
import {
  dayMonth,
  findingsWord,
  levelTag,
  overviewCounts,
  pageAttrs,
  shortDate,
} from './footprintModel';
import type { FootprintData } from './useFootprint';
import { repeatIds, useStartSearch } from './useStartSearch';
import { reportFailure } from './reportFailure';
import { checksStatus } from './removalModel';
import { NetworkRows } from './NetworkRows';
import { WideSummary } from './wide/WideSummary';
import { useWideList } from '../vacancies/list/useWideList';

const PAGE = 20;

interface ListProps {
  readonly items: readonly FootprintRiskItem[];
  readonly showLevel?: boolean;
  /** F4 «Полезное»: только «В профиль». */
  readonly profileOnly?: boolean;
  readonly onChanged: () => void;
}

/** Находки списком; больше 20 — порциями с «Показать ещё». */
export function FindingList({
  items,
  showLevel = false,
  profileOnly = false,
  onChanged,
}: ListProps) {
  const render = (item: FootprintRiskItem) => (
    <FindingRow
      key={item.id}
      item={item}
      showLevel={showLevel}
      profileOnly={profileOnly}
      onChanged={onChanged}
    />
  );
  if (items.length <= PAGE) return <ul className="rows exp-rows fp-finds">{items.map(render)}</ul>;
  return <PagedList items={items} renderItem={render} listClassName="rows exp-rows fp-finds" />;
}

function Categories({ summary }: { readonly summary: FootprintRiskSummary }) {
  const shown = summary.categories.filter((category) => category.count > 0);
  if (shown.length === 0) return null;
  return (
    <>
      <h3 className="pf-sub" id="fp-sum-t">
        Что увидит работодатель
      </h3>
      <ul className="fp-cats" aria-labelledby="fp-sum-t">
        {shown.map((category) => (
          <li className="fp-cat" key={category.id}>
            <div className="fp-cat-b">
              <div className="row-title">{category.title}</div>
              <div className="row-sub">
                {[findingsWord(category.count), category.where].filter(Boolean).join(' · ')}
              </div>
            </div>
            <span className={levelTag(category.level)}>{category.levelLabel}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

interface ViewProps {
  readonly data: FootprintData;
  readonly reload: () => void;
}

/** Числа обзора на 390 (макет G8b). */
function Counts({ items }: { readonly items: readonly FootprintRiskItem[] }) {
  return (
    <ul className="fp-m-counts">
      {overviewCounts(items).map((count) => (
        <li key={count.label} className={count.tone}>
          <b className="num">{count.value}</b>
          {count.label}
        </li>
      ))}
    </ul>
  );
}

/** Находки на 390 — своей карточкой под обзором. */
function MobileFindings({ data, reload }: ViewProps) {
  const { items } = data.summary;
  if (items.length === 0) return null;
  return (
    <section className="mod" aria-labelledby="fp-m-finds">
      <h3 className="mod-title" id="fp-m-finds">
        Находки
      </h3>
      <FindingList items={items} showLevel onChanged={reload} />
    </section>
  );
}

function SummaryLead({ data, reload }: ViewProps) {
  const { summary } = data;
  const mobile = useIsMobile();
  const checked = dayMonth(summary.checkedAt);
  return (
    <section className="lead" aria-labelledby="fp-title">
      <div className="lead-head">
        <h2 className="lead-title is-long" id="fp-title">
          {summary.headline}
        </h2>
        {checked ? <InfoTip label="Пояснение" text={`Проверено ${checked}.`} /> : null}
      </div>
      {mobile && summary.items.length > 0 ? <Counts items={summary.items} /> : null}
      {summary.items.length > 0 ? (
        <div className="actions">
          <Link className="btn is-primary" to={buildNodePath('f03')}>
            {`Разобрать ${findingsWord(summary.items.length)}`}
          </Link>
        </div>
      ) : null}
      {mobile ? null : <Categories summary={summary} />}
      {!mobile && summary.items.length > 0 ? (
        <>
          <h3 className="pf-sub">Находки</h3>
          <FindingList items={summary.items} showLevel onChanged={reload} />
        </>
      ) : null}
    </section>
  );
}

function ChecksModule({ data, reload }: ViewProps) {
  const repeat = useStartSearch(data, reload);
  const checked = dayMonth(data.summary.checkedAt);
  const status = checksStatus(data.summary.items);
  return (
    <section className="mod" aria-labelledby="fp-sum">
      <h3 className="mod-title" id="fp-sum">
        Проверки и запросы
      </h3>
      {checked || status.requests.length > 0 || data.summary.networks?.length ? (
        <dl className="kv">
          {checked ? (
            <>
              <dt>Последняя проверка</dt>
              <dd>{[checked, status.lastCheck].filter(Boolean).join(' · ')}</dd>
            </>
          ) : null}
          {status.requests.map((request) => (
            <Fragment key={request.id}>
              <dt>Жалоба отправлена</dt>
              <dd>{`${request.title} — сайту ${request.date}`}</dd>
            </Fragment>
          ))}
          <NetworkRows networks={data.summary.networks} />
        </dl>
      ) : null}
      {repeat.error ? <StatusLine state="err" text={repeat.error} /> : null}
      <div className="actions">
        <Button
          icon="refresh"
          busy={repeat.busy}
          onClick={() => void repeat.start(repeatIds(data))}
        >
          Проверить снова
        </Button>
        <Link className="row-act" to={buildNodePath('p04')}>
          <Icon name="plus" />
          Добавить опыт
        </Link>
      </div>
    </section>
  );
}

export function useRevokeConsent(reload: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  async function revoke() {
    setBusy(true);
    setError(false);
    try {
      await revokeAccountCapabilityConsent('digital_footprint');
      reload();
    } catch (reason) {
      reportFailure('согласие не отозвано', reason);
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, revoke };
}

/** «Отозвать» спрашивает подтверждение на месте: проверки и находки удалятся вместе с согласием. */
function ConsentModule({ data, reload }: ViewProps) {
  const [open, setOpen] = useState(false);
  const { busy, error, revoke } = useRevokeConsent(reload);
  const since = shortDate(data.consentGrantedAt);

  return (
    <section className="mod" aria-labelledby="fp-cons">
      <h3 className="mod-title" id="fp-cons">
        Ищем только с вашего согласия
      </h3>
      <details
        className="revoke"
        open={open}
        onToggle={(event) => setOpen((event.currentTarget as HTMLDetailsElement).open)}
      >
        <summary>
          {since ? `Согласие дано ${since} · ` : 'Согласие дано · '}
          <span className="row-act">Отозвать</span>
        </summary>
        <div className="revoke-box" role="group" aria-label="Отозвать согласие?">
          <p className="revoke-q">Отозвать согласие? Проверки и находки удалятся.</p>
          {error ? <StatusLine state="err" text="Не удалось отозвать. Повторите." /> : null}
          <div className="actions">
            <Button variant="danger" busy={busy} onClick={() => void revoke()}>
              Отозвать
            </Button>
            <Button variant="quiet" onClick={() => setOpen(false)}>
              Оставить
            </Button>
          </div>
        </div>
      </details>
    </section>
  );
}

/** P2: сводка следа, находки, проверки и согласие. */
export function SummaryView({ node, data, reload }: ViewProps & { readonly node: B640Node }) {
  const mobile = useIsMobile();
  const wide = useWideList();
  if (wide) return <WideSummary node={node} data={data} reload={reload} />;
  return (
    <div className="page two" {...pageAttrs(node)}>
      <div className="col">
        <SummaryLead data={data} reload={reload} />
        {mobile ? <MobileFindings data={data} reload={reload} /> : null}
      </div>
      <div className="col">
        <ChecksModule data={data} reload={reload} />
        {mobile && data.summary.categories.some((category) => category.count > 0) ? (
          <section className="mod">
            <Categories summary={data.summary} />
          </section>
        ) : null}
        <ConsentModule data={data} reload={reload} />
      </div>
    </div>
  );
}
