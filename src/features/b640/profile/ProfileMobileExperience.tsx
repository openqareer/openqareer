import { useState, type ReactNode } from 'react';
import type { ResumeDraft, ResumeStudioView } from '../../resume/resumeTypes';
import { Icon, Link } from '../kit';
import { buildNodePath } from '../routes';
import { IncomeRows } from './IncomeRows';
import { MobileGroup } from './MobileCells';
import { NEW_ENTRY_ID } from './newExperience';
import { nextQuestion } from './partTwoModel';
import type { ProfileIncome } from './profileExtrasApi';
import { cloudSkills, jobYears, totalYears } from './profileMobileModel';
import { jobRow, statementsOf, type JobRow } from './profileModel';
import { SkillChips } from './ProfileSections';

interface JobProps {
  readonly job: JobRow;
  readonly years: string;
  readonly first: boolean;
  /** Вопрос о пропуске этого места: ведёт на экран одного вопроса. */
  readonly gap: boolean;
  readonly extra?: ReactNode;
}

/** Место работы в ленте: свёрнуто до должности, нынешнее раскрыто. */
function TimelineJob({ job, years, first, gap, extra }: JobProps) {
  const bullets = job.team ? [...job.results, `Команда ${job.team}`] : job.results;
  return (
    <li className={first ? 'pf-m-tl is-now' : 'pf-m-tl'}>
      <details open={first}>
        <summary>
          {years ? <span className="pf-m-years num">{years}</span> : null}
          <b>{job.title}</b>
          {job.employer ? <span className="pf-m-co">{job.employer}</span> : null}
        </summary>
        <div className="pf-m-tl-b">
          {bullets.length > 0 ? (
            <ul>
              {bullets.map((text) => (
                <li key={text}>{text}</li>
              ))}
            </ul>
          ) : null}
          {gap ? (
            <Link className="pf-m-gap" to={buildNodePath('p09')}>
              <Icon name="question" />
              Не указан размер команды
            </Link>
          ) : null}
          {job.stack ? <p>{`Стек: ${job.stack}`}</p> : null}
          {extra}
          <div>
            <Link
              className="pf-m-link"
              to={job.editPath}
              aria-label={`Изменить запись: ${job.employer || job.title}`}
            >
              Изменить
            </Link>
          </div>
        </div>
      </details>
    </li>
  );
}

interface ExperienceProps {
  readonly view: ResumeStudioView;
  readonly draft: ResumeDraft;
  readonly income: ProfileIncome | null;
}

export function MobileExperience({ view, draft, income }: ExperienceProps) {
  const statements = statementsOf(view);
  const question = nextQuestion(draft);
  const now = new Date();
  return (
    <MobileGroup title="Опыт" value={totalYears(draft.experience, now)}>
      <div className="pf-m-card" id="sec-exp">
        <ol className="pf-m-tls">
          {draft.experience.map((entry, index) => (
            <TimelineJob
              key={entry.id}
              job={jobRow(entry, statements)}
              years={jobYears(entry, now)}
              first={index === 0}
              gap={question?.entryId === entry.id}
              extra={
                index === 0 && income ? (
                  <dl className="job-kv">
                    <IncomeRows initial={income} />
                  </dl>
                ) : undefined
              }
            />
          ))}
        </ol>
        <Link className="pf-m-link" to={buildNodePath('p07', { entryId: NEW_ENTRY_ID })}>
          <Icon name="plus" />
          Добавить место работы
        </Link>
      </div>
    </MobileGroup>
  );
}

/** Навыки облаком: что помещается в строку и «ещё N», раскрытые — с удалением и добавлением. */
export function MobileSkills({ draft }: { readonly draft: ResumeDraft }) {
  const names = (draft.skills ?? []).map((skill) => skill.name.trim()).filter(Boolean);
  const [open, setOpen] = useState(false);
  const { shown, rest } = cloudSkills(names);
  return (
    <MobileGroup title="Навыки">
      <div className="pf-m-card" id="sec-skills">
        {open || names.length === 0 ? (
          <SkillChips names={names} />
        ) : (
          <div className="pf-m-cloud">
            {shown.map((name) => (
              <span className="pf-m-chip" key={name}>
                {name}
              </span>
            ))}
            <button type="button" className="pf-m-chip is-more" onClick={() => setOpen(true)}>
              {rest > 0 ? `ещё ${rest}` : 'Изменить'}
            </button>
          </div>
        )}
      </div>
    </MobileGroup>
  );
}
