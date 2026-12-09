import { pluralRu } from '../../../../../shared/pluralRu';
import type { FootprintRiskSummary } from '../../../../../shared/footprintRisk';
import { Link, useIsMobile } from '../../kit';
import { buildNodePath, type B640Node } from '../../routes';
import { WideFindings } from '../FindingRow';
import { findingsWord, overviewCounts, pageAttrs } from '../footprintModel';
import { SearchState } from '../StartPanel';
import { FindingList } from '../SummaryView';
import type { FootprintData } from '../useFootprint';
import { RequestsCard } from './RequestsCard';
import { CheckCard, LinksCard, NetworksCard } from './SideCards';
import './footprint-wide.css';

/**
 * «Стоит убрать» в заголовке — то же число, что и в строке счёта под ним.
 * На 390 число стоит только в счёте (макет profile-web).
 */
function headline(summary: FootprintRiskSummary, toRemove: number, short: boolean): string | null {
  if (toRemove === 0) return summary.headline;
  const found = `Нашли ${pluralRu(summary.total, ['упоминание', 'упоминания', 'упоминаний'])}`;
  return short ? found : `${found}. ${toRemove} стоит убрать до откликов`;
}

function Lead({ summary }: { readonly summary: FootprintRiskSummary }) {
  const counts = overviewCounts(summary.items);
  // 390: кнопка закреплена над меню.
  const mobile = useIsMobile();
  return (
    <section
      className={mobile ? 'lead fp-card fp-w-lead' : 'fp-card fp-w-lead'}
      aria-labelledby="fp-title"
    >
      <div className="fp-w-h">
        <h2 id="fp-title">{headline(summary, counts[0]?.value ?? 0, mobile)}</h2>
      </div>
      {summary.items.length > 0 ? (
        <>
          <ul className="fp-w-counts">
            {counts.map((count) => (
              <li key={count.label} className={count.tone}>
                <b className="num">{count.value}</b>
                {count.label}
              </li>
            ))}
          </ul>
          <div className={mobile ? 'actions' : 'fp-w-acts'}>
            <Link className="btn is-primary" to={buildNodePath('f03')}>
              {`Разобрать ${findingsWord(summary.items.length)}`}
            </Link>
          </div>
        </>
      ) : null}
    </section>
  );
}

interface WideSummaryProps {
  readonly node: B640Node;
  readonly data: FootprintData;
  readonly reload: () => void;
}

/** v2 g08b: сводка, находки и запросы, проверка, соцсети и ссылки; на 390 — одной колонкой. */
export function WideSummary({ node, data, reload }: WideSummaryProps) {
  const { items } = data.summary;
  return (
    <div className="page pf fp-wide" {...pageAttrs(node)}>
      <SearchState data={data} onStarted={reload} />
      <Lead summary={data.summary} />
      <div className="fp-w-cols">
        <div className="fp-w-col">
          {items.length > 0 ? (
            <section className="fp-card" aria-labelledby="fp-w-finds">
              <div className="fp-w-h is-line">
                <h2 id="fp-w-finds">Находки</h2>
                <span className="num">{items.length}</span>
              </div>
              <WideFindings.Provider value>
                <FindingList items={items} showLevel onChanged={reload} />
              </WideFindings.Provider>
            </section>
          ) : null}
          <RequestsCard data={data} reload={reload} />
        </div>
        <div className="fp-w-col">
          <CheckCard data={data} />
          <NetworksCard networks={data.summary.networks} />
          <LinksCard plan={data.plan} />
        </div>
      </div>
    </div>
  );
}
