import { useId } from 'react';
import type { MatchedVacancyItem } from '../../../../coach/cabinetTypes';
import type { ApplicationView } from '../../../../applications/applicationsApi';
import { pressApply } from '../../../apply/applyIntent';
import { Icon, Link } from '../../../kit';
import { buildNodePath } from '../../../routes';
import { NO_COMPANY } from '../../companyPath';
import { isoRowDate, rowDate, rowFormat, rowGeo } from '../../format';
import { onlyArea } from '../Head';
import type { useSave } from '../useSave';
import type { ComposeAction } from '../waysModel';
import { ErrorRow } from './parts';
import { MoreMenu } from './MoreMenu';
import { Quota } from './Quota';
import type { QuotaView } from './quotaView';
import { isEuOnly } from './scopeRisk';
import type { DeskWay } from './waysView';

interface WayButtonProps {
  readonly way: DeskWay;
  readonly vacancyId: string;
  readonly onCompose: (action: ComposeAction) => void;
}

function WayButton({ way, vacancyId, onCompose }: WayButtonProps) {
  const { action, primary } = way;
  if (!action) return null;
  const className = primary ? 'btn is-primary is-lg' : 'btn is-quiet';
  if (action.kind === 'compose') {
    return (
      <button className={className} type="button" onClick={() => onCompose(action)}>
        {way.buttonLabel}
      </button>
    );
  }
  if (action.kind === 'external') {
    return (
      <a className={className} href={action.url} target="_blank" rel="noopener noreferrer">
        {way.buttonLabel}
      </a>
    );
  }
  return (
    <Link
      className={className}
      to={buildNodePath('o02', { responseId: vacancyId })}
      onClick={() => pressApply(vacancyId)}
    >
      {way.buttonLabel}
    </Link>
  );
}

export function Ways(props: {
  readonly ways: readonly DeskWay[];
  readonly vacancyId: string;
  readonly onCompose: (action: ComposeAction) => void;
}) {
  const headId = useId();
  if (props.ways.length === 0) return null;
  return (
    <section className="vc2-ways" aria-labelledby={headId}>
      <h3 id={headId}>Как откликнуться</h3>
      <ul>
        {props.ways.map((way) => (
          <li key={way.id} className={way.primary ? 'is-next' : undefined}>
            <div className="vc2-grow">
              <b>{way.title}</b>
              {way.sub ? <span className="vc2-s">{way.sub}</span> : null}
            </div>
            <WayButton way={way} vacancyId={props.vacancyId} onCompose={props.onCompose} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function Applied({ application }: { readonly application: ApplicationView }) {
  const date = application.appliedAt ? isoRowDate(application.appliedAt) : '';
  return (
    <div className="vc2-applied">
      <span className="vc2-pill">
        <Icon name="check" />
        {date ? `Откликнулись ${date}` : 'Откликнулись'}
      </span>
      <Link className="btn vc2-line" to={buildNodePath('o01c', { responseId: application.id })}>
        Открыть отклик
      </Link>
    </div>
  );
}

/** «Москва, гибрид · 27.11»; у удалёнки с чужими странами — «Удалённо · только …». */
function placeLine(item: MatchedVacancyItem, countryRisk: boolean): string {
  const area = countryRisk ? onlyArea(rowGeo(item)) : rowGeo(item);
  const geo = isEuOnly(item.cluster.remoteScope) ? 'Удалённо · только из ЕС' : area;
  const format = geo.startsWith('Удалённо') ? '' : rowFormat(item).toLocaleLowerCase('ru');
  return [[geo, format].filter(Boolean).join(', '), rowDate(item)].filter(Boolean).join(' · ');
}

export interface HeadCardProps {
  readonly item: MatchedVacancyItem;
  readonly vacancyId: string;
  readonly companyPath: string | null;
  readonly ways: readonly DeskWay[];
  readonly quota: QuotaView | null;
  readonly save: ReturnType<typeof useSave>;
  /** Отклик по вакансии уже отправлен. */
  readonly applied: ApplicationView | undefined;
  readonly risk: string | undefined;
  readonly onCompose: (action: ComposeAction) => void;
  /** Телефон (B821): сумма в шапке, а «Как откликнуться» стоит отдельным блоком ниже. */
  readonly phoneMoney?: { readonly big: string; readonly sub: string } | null;
}

function Tools({ item, vacancyId, save }: Pick<HeadCardProps, 'item' | 'vacancyId' | 'save'>) {
  const button = save.button;
  return (
    <div className="vc2-tools">
      {button ? (
        <button
          className="vc2-ib vc2-save"
          type="button"
          aria-pressed={button.saved}
          aria-label="Сохранить вакансию"
          aria-busy={button.busy || undefined}
          disabled={button.busy}
          onClick={button.onToggle}
        >
          <Icon name="bookmark" />
        </button>
      ) : null}
      <MoreMenu vacancyId={vacancyId} title={item.cluster.canonicalTitle} />
    </div>
  );
}

/** Верхняя карточка g16: название, компания, «Как откликнуться» и остаток откликов. */
export function HeadCard(props: HeadCardProps) {
  const { item, companyPath, save, applied, risk } = props;
  const company = item.cluster.canonicalCompany?.trim() || NO_COMPANY;
  return (
    <section className="vc2-card vc2-head" aria-labelledby="vc-title">
      <div className="vc2-top">
        <div className="vc2-grow">
          <h2 id="vc-title">{item.cluster.canonicalTitle}</h2>
          <p className="vc2-co">
            {companyPath ? <Link to={companyPath}>{company}</Link> : company}
            {' · '}
            {placeLine(item, risk !== undefined)}
          </p>
        </div>
        <Tools item={item} vacancyId={props.vacancyId} save={save} />
      </div>
      {props.phoneMoney ? (
        <p className="vc2-pay">
          <b>{props.phoneMoney.big}</b> {props.phoneMoney.sub}
        </p>
      ) : null}
      {risk ? (
        <p className="vc2-gap-row">
          <Icon name="warn" />
          {risk}
        </p>
      ) : null}
      {save.failed ? <ErrorRow text="Не удалось сохранить." onRetry={save.retry} /> : null}
      {applied ? (
        <Applied application={applied} />
      ) : props.phoneMoney === undefined ? (
        <>
          <Ways ways={props.ways} vacancyId={props.vacancyId} onCompose={props.onCompose} />
          <Quota view={props.quota} />
        </>
      ) : null}
    </section>
  );
}
