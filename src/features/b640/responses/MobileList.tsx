import { Icon, Link, useIsMobile, ActionDock } from '../kit';
import { buildNodePath } from '../routes';
import { ownPanelPath } from '../vacancies/list/ownPanelLink';
import { AutomationBar, type useAutomationLoad } from './AutomationBar';
import { Numbers, Sources } from './FunnelStrip';
import { funnelSummary, type ListedResponse } from './model/responseList';

export function OwnResponseLink({ manual = false }: { readonly manual?: boolean }) {
  const mobile = useIsMobile();
  const short = manual ? 'Добавить отклик вручную' : 'Добавить отклик';
  return (
    <Link className="row-act" to={ownPanelPath()}>
      <Icon name="plus" />
      {mobile ? short : 'Откликнулся сам — добавить'}
    </Link>
  );
}

/** e04 на 390: что здесь будет, ручное добавление и закреплённый путь к вакансиям. */
export function EmptyResponsesMobile({ nodeCode }: { readonly nodeCode: string }) {
  return (
    <div className="page ot-empty" data-b640-node={nodeCode} data-b640-section="responses">
      <section className="ot-m-card" aria-labelledby="oe-title">
        <h2 id="oe-title">Откликов пока нет</h2>
        <p>Здесь будут все ваши отклики и ответы компаний.</p>
        <OwnResponseLink manual />
      </section>
      <ActionDock
        kind="auto"
        primary={
          <Link className="btn is-primary" to={buildNodePath('s07')}>
            Подобрать вакансии
          </Link>
        }
      />
    </div>
  );
}

interface OverviewProps {
  readonly items: readonly ListedResponse[];
  readonly automation: ReturnType<typeof useAutomationLoad>;
}

/** g20, первые дни: числа и автоотклики одной карточкой под списком. */
export function OverviewCard({ items, automation }: OverviewProps) {
  const summary = funnelSummary(items);
  const sent = summary.sent > 0 || summary.auto > 0;
  return (
    <>
      <section className="ot-m-ov" aria-label="Отклики в цифрах">
        {sent ? (
          <Numbers summary={summary} />
        ) : (
          <div className="ot-m-nosent">
            <p>Отправленных откликов пока нет</p>
            <Link className="btn" to={buildNodePath('s07')}>
              Подобрать вакансии
            </Link>
          </div>
        )}
        <AutomationBar {...automation} />
      </section>
      <div className="rw-fn ot-m-src">
        <Sources summary={summary} />
      </div>
    </>
  );
}
