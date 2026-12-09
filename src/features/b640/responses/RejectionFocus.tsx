import { Icon, Link } from '../kit';
import { buildNodePath } from '../routes';
import type { ListedResponse } from './model/responseList';
import { longDate } from './model/responseRow';
import { RejectionReasonForm } from './RejectionReasonForm';
import { ResponsesTabs } from './ResponsesTabs';

interface RejectionFocusProps {
  readonly nodeCode: string;
  readonly item: ListedResponse;
}

/** g22o: «чего не хватило» по одному отказу, с возвратом к разбору. */
export function RejectionFocus({ nodeCode, item }: RejectionFocusProps) {
  const { application, row } = item;
  return (
    <div className="page rv-focus" data-b640-node={nodeCode} data-b640-section="responses">
      <ResponsesTabs />
      <section className="ot-m-card" aria-labelledby="ok-title">
        <Link className="row-act" to={buildNodePath('o07')}>
          <Icon name="left" />К разбору
        </Link>
        <h2 id="ok-title">{row.role}</h2>
        <p className="rv-sub">{`${row.company} · отказ ${longDate(application.stageChangedAt)}`}</p>
        <RejectionReasonForm key={application.id} applicationId={application.id} focus />
      </section>
    </div>
  );
}
