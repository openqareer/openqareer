import { useNarrowScreen } from '../../../career/useNarrowScreen';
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

/** Телефон (B821): строка требования раскрывается до пояснения; «нет» и «проверить» — сразу. */
function PhoneLine({ line }: { readonly line: ReqLine }) {
  if (line.check) {
    return (
      <Link className="vc2-rq" to={buildNodePath('c04')} aria-label={`Проверить: ${line.text}`}>
        <Icon name={ICONS[line.kind]} />
        <span className="vc2-grow">{line.text}</span>
        <span className="vc2-s">{line.note}</span>
        <Icon name="right" />
      </Link>
    );
  }
  if (line.kind === 'no') {
    return (
      <div className="vc2-rq">
        <Icon name={ICONS[line.kind]} />
        <span className="vc2-grow">{line.text}</span>
        <span className="vc2-s">{line.note}</span>
      </div>
    );
  }
  return (
    <details>
      <summary className="vc2-rq">
        <Icon name={ICONS[line.kind]} />
        <span className="vc2-grow">{line.text}</span>
        <Icon name="down" />
      </summary>
      <p className="vc2-s">{line.note}</p>
    </details>
  );
}

function Lines({ lines }: { readonly lines: readonly ReqLine[] }) {
  const phone = useNarrowScreen();
  if (phone) {
    return (
      <ul className="vc2-req is-phone">
        {lines.map((line) => (
          <li key={line.id} className={`is-${line.kind}`}>
            <PhoneLine line={line} />
          </li>
        ))}
      </ul>
    );
  }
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
  const phone = useNarrowScreen();
  // На телефоне совет прячется под «Как посчитано»: сверху только число и вывод.
  const advice = caveat ? null : (
    <p className="vc2-advice">
      <Icon name="sparkle" />
      <span>{adviceText(view)}</span>
    </p>
  );
  return (
    <div className="vc2-pct">
      <div className="vc2-big">
        {vacancyFitPercent(view)}
        <span> %</span>
      </div>
      <div>
        <h2 id={titleId}>{fitTitle(view)}</h2>
        {phone ? null : advice}
        <details className="vc2-how">
          <summary>Как посчитано</summary>
          {phone ? advice : null}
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
  // Макет B821: на телефоне пояснения к состояниям короче.
  const phone = useNarrowScreen();
  if (state === 'busy') {
    return (
      <section className="vc2-card vc2-busy" role="status" aria-busy="true">
        <div className="vc2-pct">
          <div className="vc2-big">…</div>
          <div>
            <b>Считаем совпадение</b>
            {phone ? null : <p className="vc2-sub">Появится через минуту</p>}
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
      <Notice
        title="Нет профиля"
        text={phone ? '' : 'Загрузите резюме, и посчитаем совпадение с этой вакансией.'}
      >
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
    return <Notice title="Мало требований для расчёта" text={fewText(fit.view, phone)} />;
  }
  return <Ready view={fit.view} vacancyId={vacancyId} onAnswered={fit.retry} />;
}
