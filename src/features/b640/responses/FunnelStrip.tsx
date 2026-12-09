import { Icon, InfoTip, Link, useIsMobile } from '../kit';
import { buildNodePath } from '../routes';
import { funnelSummary, type FunnelSummary, type ListedResponse } from './model/responseList';
import { pluralRu } from './model/responseRow';

/** Сколько названий компаний с отказом показать в полосе. */
const REJECTED_NAMES = 3;

export function Numbers({ summary }: { readonly summary: FunnelSummary }) {
  const offers = pluralRu(summary.offer, ['оффер', 'оффера', 'офферов']);
  const numbers = [
    ['Отправлено', summary.sent],
    ['Ответили', summary.responded],
    ['Интервью', summary.interview],
    [offers.charAt(0).toUpperCase() + offers.slice(1), summary.offer],
  ] as const;
  return (
    <dl className="rw-fn-n">
      {numbers.map(([label, value]) => (
        <div key={label} className={value > 0 ? 'is-on' : undefined}>
          <dt>{label}</dt>
          <dd className="num">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

const SOURCE_COLUMNS = [
  ['Отправлено', 'Отпр.'],
  ['Ответили', 'Отв.'],
  ['Интервью', 'Инт.'],
] as const;

interface SourcesProps {
  readonly summary: FunnelSummary;
  /** 390, первые дни: «По площадкам» — своя строка со значком (макет g20). */
  readonly icon?: boolean;
}

export function Sources({ summary, icon = false }: SourcesProps) {
  const mobile = useIsMobile();
  if (summary.sources.length === 0) return null;
  return (
    <details className="rw-fn-d">
      <summary>
        {icon ? <Icon name="chartbar" className="rw-fn-i" /> : null}
        По площадкам
        {icon ? <Icon name="down" className="rw-fn-chev" /> : null}
      </summary>
      <div className="rw-fn-pop" role="group" aria-label="Отклики по площадкам">
        <table className="fv-table">
          <thead>
            <tr>
              <th scope="col">Площадка</th>
              {SOURCE_COLUMNS.map(([full, short]) => (
                <th scope="col" key={full} aria-label={mobile ? full : undefined}>
                  {mobile ? short : full}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {summary.sources.map((source) => (
              <tr key={source.source}>
                <th scope="row">{source.sourceLabel}</th>
                <td className="num">{source.total}</td>
                <td className="num">{source.responded}</td>
                <td className="num">{source.interview}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

function autoNote(summary: FunnelSummary): string {
  const sent = `${summary.auto} ${pluralRu(summary.auto, ['автоотклик', 'автоотклика', 'автооткликов'])}`;
  const answers = `${summary.autoResponded} ${pluralRu(summary.autoResponded, ['ответ', 'ответа', 'ответов'])}`;
  return `Автоотклики считаются отдельно: в эти числа не входят ${sent} и ${answers} на них.`;
}

function RemindLink({ remind }: { readonly remind: readonly ListedResponse[] }) {
  if (remind.length === 0) return null;
  const forms = ['компании', 'компаниям', 'компаниям'] as const;
  return (
    <Link
      className="btn is-line rw-fn-r"
      to={buildNodePath('o01c', { responseId: remind[0].row.id })}
    >
      {`Напомнить ${remind.length} ${pluralRu(remind.length, forms)}`}
    </Link>
  );
}

/**
 * Числа воронки над списком «Откликов» (v2 g20): «Воронка» больше не вкладка.
 * Пока ничего не отправлено, полосы нет: список говорит сам.
 */
export function FunnelStrip({ items }: { readonly items: readonly ListedResponse[] }) {
  const summary = funnelSummary(items);
  if (summary.sent === 0 && summary.auto === 0) return null;
  return (
    <section className="rw-fn" aria-label="Отклики в цифрах">
      <Numbers summary={summary} />
      {summary.auto > 0 ? <InfoTip label="Что не входит в числа" text={autoNote(summary)} /> : null}
      <div className="rw-fn-a">
        <Sources summary={summary} />
        <RemindLink remind={summary.remind} />
      </div>
    </section>
  );
}

/** Полоса отказов: путь к «Разбору отказов», который больше не вкладка. */
export function RejectionStrip({ items }: { readonly items: readonly ListedResponse[] }) {
  const rejected = items.filter((item) => item.application.stage === 'rejected');
  if (rejected.length === 0) return null;
  const names = [...new Set(rejected.map((item) => item.row.company))].slice(0, REJECTED_NAMES);
  const title = `${rejected.length} ${pluralRu(rejected.length, ['отказ', 'отказа', 'отказов'])}: что поправить`;
  return (
    <section className="rw-rj" aria-labelledby="rw-rj-t">
      <div className="rw-rj-t">
        <h2 id="rw-rj-t">{title}</h2>
        <span className="s">{names.join(', ')}</span>
      </div>
      <Link className="btn is-line" to={buildNodePath('o07')}>
        Разобрать отказы
      </Link>
    </section>
  );
}
