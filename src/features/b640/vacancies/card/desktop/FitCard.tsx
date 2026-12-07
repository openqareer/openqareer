import { useId } from 'react';
import type { VacancyFitView } from '../../../../../../shared/vacancyFit';
import { vacancyFitPercent } from '../../../../../../shared/vacancyFitPercent';
import { Icon, Link, type IconName } from '../../../kit';
import { buildNodePath } from '../../../routes';
import { fitBlockState } from '../fitRows';
import type { VacancyFitState } from '../useVacancyFit';
import {
  adviceText,
  caveatText,
  countedLines,
  fewText,
  fitTitle,
  gapLine,
  howText,
  wishLines,
  type ReqLine,
} from './fitModel';
import { GapQuestion } from './GapQuestion';
import { ErrorRow, Notice } from './parts';

const ICONS: Readonly<Record<ReqLine['kind'], IconName>> = {
  yes: 'checkc',
  part: 'minus',
  no: 'warn',
  unk: 'question',
};

function Lines({ lines }: { readonly lines: readonly ReqLine[] }) {
  return (
    <ul className="vc2-req">
      {lines.map((line) => (
        <li key={line.id} className={`is-${line.kind}`}>
          <Icon name={ICONS[line.kind]} />
          <div>
            {line.text}
            <span className="vc2-s">{line.note}</span>
          </div>
          {line.check ? (
            <Link
              className="btn is-quiet"
              to={buildNodePath('c04')}
              aria-label={`Проверить: ${line.text}`}
            >
              Проверить
            </Link>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

/** «86 %», «6 из 7 требований…», совет и «Как посчитано». */
function Summary({ view, titleId }: { readonly view: VacancyFitView; readonly titleId: string }) {
  const caveat = caveatText(view);
  return (
    <div className="vc2-pct">
      <div className="vc2-big">
        {vacancyFitPercent(view)}
        <span> %</span>
      </div>
      <div>
        <h2 id={titleId}>{fitTitle(view)}</h2>
        {caveat ? null : (
          <p className="vc2-advice">
            <Icon name="sparkle" />
            <span>{adviceText(view)}</span>
          </p>
        )}
        <details className="vc2-how">
          <summary>Как посчитано</summary>
          <p>{howText(view)}</p>
        </details>
      </div>
    </div>
  );
}

function Caveat({ text }: { readonly text: string }) {
  return (
    <section className="vc2-card vc2-verdict" aria-label="Совет ИИ-консультанта">
      <span aria-hidden="true">
        <Icon name="sparkle" />
      </span>
      <div>
        <p className="vc2-k">ИИ-консультант</p>
        <h2>Можно, с оговоркой</h2>
        <p className="vc2-sub">{text}</p>
      </div>
    </section>
  );
}

function Ready({ view, vacancyId, onAnswered }: ReadyProps) {
  const titleId = useId();
  const wishes = wishLines(view);
  const caveat = caveatText(view);
  const gap = gapLine(view);
  return (
    <>
      {caveat ? <Caveat text={caveat} /> : null}
      <section className="vc2-card vc2-fit" aria-labelledby={titleId}>
        <Summary view={view} titleId={titleId} />
        <Lines lines={countedLines(view)} />
        {gap ? (
          <GapQuestion key={gap.id} vacancyId={vacancyId} gap={gap} onAnswered={onAnswered} />
        ) : null}
        {wishes.length > 0 ? (
          <>
            <h3>Будет плюсом</h3>
            <Lines lines={wishes} />
          </>
        ) : null}
      </section>
    </>
  );
}

interface ReadyProps {
  readonly view: VacancyFitView;
  readonly vacancyId: string;
  readonly onAnswered: () => void;
}

const RESET = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long' });

function limitText(resetsAt: string | undefined): string {
  const date = resetsAt ? new Date(resetsAt) : null;
  return date && !Number.isNaN(date.getTime())
    ? `Новые расчёты появятся ${RESET.format(date)}.`
    : 'Новые расчёты появятся в следующем месяце.';
}

/** Совпадение во всех состояниях g16z: считаем, не вышло, нет профиля, мало требований, разбор. */
export function FitCard({
  fit,
  vacancyId,
}: {
  readonly fit: VacancyFitState;
  readonly vacancyId: string;
}) {
  const state = fitBlockState(fit.view, fit.failed);
  if (state === 'busy') {
    return (
      <section className="vc2-card vc2-busy" role="status" aria-busy="true">
        <div className="vc2-pct">
          <div className="vc2-big">…</div>
          <div>
            <b>Считаем совпадение</b>
            <p className="vc2-sub">Появится через минуту</p>
          </div>
        </div>
      </section>
    );
  }
  if (state === 'err') {
    return (
      <section className="vc2-card">
        <ErrorRow text="Не удалось посчитать совпадение." onRetry={fit.retry} />
      </section>
    );
  }
  if (state === 'none') {
    return (
      <Notice title="Нет профиля" text="Загрузите резюме, и посчитаем совпадение с этой вакансией.">
        <Link className="btn vc2-line" to={buildNodePath('p04')}>
          Добавить опыт
        </Link>
      </Notice>
    );
  }
  if (fit.view?.state === 'limited') {
    return <Notice title="Расчёты на месяц закончились" text={limitText(fit.view.resetsAt)} />;
  }
  if (state === 'few' || !fit.view) {
    return <Notice title="Мало требований для расчёта" text={fewText(fit.view)} />;
  }
  return <Ready view={fit.view} vacancyId={vacancyId} onAnswered={fit.retry} />;
}
