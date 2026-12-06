import { useCallback, useState } from 'react';
import type { ApplicationView } from '../../../../server/domain/applicationDerivedFields';
import { listApplicationsPool } from '../../applications/applicationsApi';
import { Icon, Link } from '../kit';
import { useAsync } from '../responses/data/useAsync';
import { buildNodePath } from '../routes';
import { choiceTitle, interviewChoices } from './model/switcherModel';

function Choices({ currentId }: { readonly currentId: string }) {
  const load = useCallback(
    async (signal: AbortSignal) =>
      interviewChoices((await listApplicationsPool({}, signal)).items, new Date()),
    [],
  );
  const { state } = useAsync(load, 'Список интервью не загрузился.');
  if (state.status === 'error') return <p className="iv-sw-note">{state.error}</p>;
  return (
    <ul className="iv-sw-list" aria-label="Интервью">
      {(state.data ?? []).map((choice) => (
        <li key={choice.id}>
          <Link
            to={buildNodePath(choice.past ? 'i04' : 'i01', { responseId: choice.id })}
            aria-current={choice.id === currentId ? 'true' : undefined}
          >
            <b>{choice.title}</b>
            <span>{choice.sub}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Шапка контекста на 390 (макет g24): крупная роль, выбор другого интервью и «Открыть отклик». */
export function MobileInterviewHead(props: {
  readonly response: ApplicationView;
  readonly meta: readonly string[];
}) {
  const title = choiceTitle(props.response);
  const [open, setOpen] = useState(false);
  return (
    <div className="iv-ctx">
      <details className="iv-sw" onToggle={(event) => setOpen(event.currentTarget.open)}>
        <summary aria-label={`Интервью: ${title}. Выбрать другое`}>
          <span className="iv-sw-t">
            <h2>{title}</h2>
            {props.meta.length > 0 ? (
              <ul className="ctx-meta">
                {props.meta.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            ) : null}
          </span>
          <Icon name="down" />
        </summary>
        {open ? <Choices currentId={props.response.id} /> : null}
      </details>
      <Link
        className="row-act iv-open"
        to={buildNodePath('o01c', { responseId: props.response.id })}
      >
        Открыть отклик
      </Link>
    </div>
  );
}
