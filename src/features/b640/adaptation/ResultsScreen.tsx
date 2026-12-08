import type { CareerDiaryResults90 } from '../../../../shared/careerDiaryCheckpoints';
import { Icon } from '../kit';
import { StatusLine } from '../kit/ResultLine';
import { useIsMobile } from '../kit/useMediaQuery';
import { buildNodePath, type B640Node } from '../routes';
import { Link } from '../shell/Link';
import { useScreenChrome, useShell } from '../shell/ShellContext';
import { addDays, dayLabel } from './adaptationModel';
import { AdaptationGate } from './AdaptationGate';
import { getResults90 } from './checkpointsApi';
import { CopyText } from './CopyText';
import { ResultRows } from './ResultRows';
import { TransferBar, useAchievedCards, useRowPick } from './ResultsTransfer';
import { useCheckpoint } from './useCheckpoint';

/** День итогов — 91-й день на новом месте, с годом: «1 марта 2027». */
function summaryDay(periodTo: string): string {
  const day = addDays(periodTo, 1);
  return `${dayLabel(day)} ${day.slice(0, 4)}`;
}

/** Дальше от итогов: на 390 по макету — в первой карточке, на 1440 — под разговором. */
function NextLinks() {
  return (
    <div className="actions dn-links">
      <Link className="row-act" to={buildNodePath('d00')}>
        Цели на год вперёд
      </Link>
      <Link className="row-act" to={buildNodePath('s12')}>
        Что дальше в роли
      </Link>
    </div>
  );
}

function Lead({ results }: { readonly results: CareerDiaryResults90 }) {
  const { cards, replace } = useAchievedCards(results.items);
  const mobile = useIsMobile();
  const moved = new Set(cards.filter((card) => card.details.transfer).map((card) => card.id));
  const pick = useRowPick(cards);
  return (
    <>
      <section className="lead" aria-labelledby="rs-title">
        <h2 className="lead-title is-long" id="rs-title">
          Итоги 90 дней
        </h2>
        <p className="lead-sub">{summaryDay(results.periodTo)}</p>
        <TransferBar cards={cards} onDone={replace} rows={mobile ? pick : undefined} />
        <ResultRows
          results={results}
          moved={moved}
          pick={mobile ? { cards, skipped: pick.skipped, toggle: pick.toggle } : undefined}
        />
        {mobile ? <NextLinks /> : null}
      </section>
      {results.resumeText ? (
        <section className="mod" aria-labelledby="rs-cv">
          <h3 className="mod-title" id="rs-cv">
            Для резюме
          </h3>
          <p className="dn-quote">{results.resumeText}</p>
          <CopyText text={results.resumeText} />
        </section>
      ) : null}
    </>
  );
}

function Talk({ results }: { readonly results: CareerDiaryResults90 }) {
  const { openConsultant } = useShell();
  const mobile = useIsMobile();
  // На 390 ссылки уже в первой карточке: без текста разговора блок был бы пустым.
  if (mobile && !results.talkText) return null;
  return (
    <section
      className="mod"
      {...(results.talkText ? { 'aria-labelledby': 'rs-raise' } : { 'aria-label': 'Что дальше' })}
    >
      {/* Без текста заголовок не показывается: пустой блок «для разговора» вводит в заблуждение. */}
      {results.talkText ? (
        <>
          <h3 className="mod-title" id="rs-raise">
            Для разговора об итоговой оценке
          </h3>
          <p className="dn-quote">{results.talkText}</p>
          {/* B645-2: как в макете d04 и как «Подготовить разговор» в «Росте» — разговор готовится с консультантом. */}
          <div className="actions">
            <button className="btn" type="button" onClick={() => openConsultant()}>
              <Icon name="file" />
              Подготовить разговор
            </button>
          </div>
        </>
      ) : null}
      {mobile ? null : <NextLinks />}
    </section>
  );
}

function ResultsBody({ workplaceId }: { readonly workplaceId: string }) {
  const { data, reload } = useCheckpoint(workplaceId, getResults90);
  if (data.state === 'loading')
    return (
      <div className="col">
        <StatusLine state="wait" text="Собираем итоги" />
      </div>
    );
  if (data.state === 'error') {
    return (
      <div className="col">
        <StatusLine
          state="err"
          text="Итоги не загрузились"
          action={
            <button className="row-act" type="button" onClick={reload}>
              Повторить
            </button>
          }
        />
      </div>
    );
  }
  return (
    <>
      <div className="col">
        <Lead results={data.value} />
      </div>
      <div className="col">
        <Talk results={data.value} />
      </div>
    </>
  );
}

/** Экран d04: цели за 90 дней со статусами и два текста — для резюме и для разговора об оценке. */
export function ResultsScreen({ node }: { readonly node: B640Node }) {
  useScreenChrome({ rootData: { mtight: '1' } });
  return (
    <AdaptationGate node={node} split>
      {(data) => <ResultsBody workplaceId={data.workplace.id} />}
    </AdaptationGate>
  );
}
