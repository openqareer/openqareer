import { pluralRu } from '../../../../shared/pluralRu';
import type { ResumeExperienceInput, ResumeStudioView } from '../../resume/resumeTypes';
import type { ResumeDraft } from '../../resume/resumeTypes';
import { Icon, Link } from '../kit';
import { buildNodePath } from '../routes';
import { DesktopIncome } from './DesktopIncome';
import { desktopTotalYears, desktopYears } from './desktopModel';
import { PlaceEdit, PlaceNew } from './DesktopPlaceForm';
import { NEW_ENTRY_ID } from './newExperience';
import { nextQuestion } from './partTwoModel';
import type { ProfileIncome } from './profileExtrasApi';
import { jobRow, splitVisible, statementsOf, type JobRow } from './profileModel';

const JOBS_VISIBLE = 3;

interface JobProps {
  readonly job: JobRow;
  readonly entry: ResumeExperienceInput;
  readonly income: ProfileIncome | null;
  /** По этому месту открыт вопрос о команде. */
  readonly asked: boolean;
}

function Job({ job, entry, income, asked }: JobProps) {
  const hasTeam = job.results.some((result) => /команд/iu.test(result));
  const results = job.team && !hasTeam ? [...job.results, `Команда ${job.team}`] : job.results;
  return (
    <li className={entry.current ? 'is-now' : undefined}>
      <span className="dot" aria-hidden="true" />
      <div className="head">
        <div className="grow">
          <span className="yrs">{desktopYears(entry, new Date())}</span>
          <b>{job.title}</b>
          <span className="co">{job.employer}</span>
        </div>
        <Link
          className="btn is-quiet"
          to={job.editPath}
          aria-label={`Изменить запись: ${job.employer || job.title}`}
        >
          Изменить
        </Link>
      </div>
      {results.length > 0 ? (
        <ul className="res">
          {results.map((result) => (
            <li key={result}>{result}</li>
          ))}
        </ul>
      ) : null}
      {asked ? (
        <Link className="gap-row" to={buildNodePath('p09')}>
          <Icon name="question" />
          Не указан размер команды
        </Link>
      ) : null}
      {job.stack ? (
        <p className="tstack">
          <span className="sk">Стек:</span> {job.stack}
        </p>
      ) : null}
      {income ? <DesktopIncome initial={income} /> : null}
    </li>
  );
}

interface Props {
  readonly view: ResumeStudioView;
  readonly draft: ResumeDraft;
  readonly income: ProfileIncome | null;
  /** p07: это место правится прямо в карточке (макет g09). */
  readonly editId?: string;
}

/** Форма нового места или строка о записи, которой уже нет. */
function AboveList({ draft, editId }: Pick<Props, 'draft' | 'editId'>) {
  if (editId === NEW_ENTRY_ID) return <PlaceNew />;
  if (editId === undefined || draft.experience.some((entry) => entry.id === editId)) return null;
  return (
    <>
      <p className="mx-miss">Такой записи в профиле нет</p>
      <Link className="btn is-quiet" to={buildNodePath('s01')}>
        Открыть профиль
      </Link>
    </>
  );
}

/** «Опыт»: места работы лентой, доход у нынешнего, «Добавить место работы». */
export function DesktopExperience({ view, draft, income, editId }: Props) {
  const statements = statementsOf(view);
  const askedId = nextQuestion(draft)?.entryId;
  const { shown, rest } = splitVisible(draft.experience, JOBS_VISIBLE);
  const item = (entry: ResumeExperienceInput, index: number) =>
    entry.id === editId ? (
      <li key={entry.id} className={entry.current ? 'is-now' : undefined}>
        <span className="dot" aria-hidden="true" />
        <PlaceEdit entry={entry} statements={statements} />
      </li>
    ) : (
      <Job
        key={entry.id}
        entry={entry}
        job={jobRow(entry, statements)}
        income={index === 0 ? income : null}
        asked={entry.id === askedId}
      />
    );
  return (
    <section className="card" aria-labelledby="mx-exp">
      <div className="sec-h">
        <h2 id="mx-exp">Опыт</h2>
        <span className="num">{desktopTotalYears(draft.experience, new Date())}</span>
      </div>
      <AboveList draft={draft} editId={editId} />
      <ol className="tl">{shown.map(item)}</ol>
      {rest.length > 0 ? (
        <details className="mx-more" open={rest.some((entry) => entry.id === editId) || undefined}>
          <summary className="btn is-quiet">
            {`Ещё ${pluralRu(rest.length, ['место работы', 'места работы', 'мест работы'])}`}
          </summary>
          <ol className="tl">{rest.map((entry) => item(entry, -1))}</ol>
        </details>
      ) : null}
      <Link className="btn is-quiet mx-add" to={buildNodePath('p07', { entryId: NEW_ENTRY_ID })}>
        <Icon name="plus" />
        Добавить место работы
      </Link>
    </section>
  );
}
