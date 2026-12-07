import type { ReactNode } from 'react';
import { pluralRu } from '../../../../shared/pluralRu';
import { getRoleHypotheses } from '../../coach/coachApi';
import { getResumeStudio } from '../../resume/resumeApi';
import type { ResumeDraft } from '../../resume/resumeTypes';
import { loadConditions } from '../career/conditionsApi';
import { Icon, Link } from '../kit';
import { buildNodePath } from '../routes';
import { useLoad } from './useLoad';
import { experienceTags } from './wide/wideModel';

const SKILLS_SHOWN = 3;
const readDraft = () => getResumeStudio().then((view) => view.draft);

function Step({
  title,
  state,
  children,
}: {
  readonly title: string;
  readonly state?: string;
  readonly children: ReactNode;
}) {
  return (
    <li className="is-ok">
      <span className="st-dot">
        <Icon name="check" />
      </span>
      <div>
        <div className="st-step-t">{title}</div>
        {children}
      </div>
      <span className="st-step-s">{state}</span>
    </li>
  );
}

function Tags({ shown, total }: { readonly shown: readonly string[]; readonly total: number }) {
  const left = total - shown.length;
  return (
    <ul className="st-tags">
      {shown.map((tag) => (
        <li key={tag}>{tag}</li>
      ))}
      {left > 0 ? <li>ещё {left}</li> : null}
    </ul>
  );
}

/** g03: что прочитано из резюме. Пустые разделы не показываем. */
function Read({
  draft,
  searchLocations,
}: {
  readonly draft: ResumeDraft;
  readonly searchLocations: readonly string[];
}) {
  const places = draft.experience.length;
  const skills = (draft.skills ?? []).map((skill) => skill.name);
  // Нет города в резюме — показываем ответ кандидата из вопроса o03.
  const where = draft.candidate.contact?.location?.trim() || searchLocations.join(', ');
  return (
    <ol className="st-steps">
      {places > 0 ? (
        <Step title="Места работы" state={pluralRu(places, ['место', 'места', 'мест'])}>
          <Tags shown={experienceTags(draft, new Date())} total={places} />
        </Step>
      ) : null}
      {skills.length > 0 ? (
        <Step
          title="Навыки и образование"
          state={pluralRu(skills.length, ['навык', 'навыка', 'навыков'])}
        >
          <Tags shown={skills.slice(0, SKILLS_SHOWN)} total={skills.length} />
        </Step>
      ) : null}
      {where ? (
        <Step title="Где ищете работу">
          <div className="st-step-s">{where}</div>
        </Step>
      ) : null}
    </ol>
  );
}

export function DoneStep({ onFinish }: { readonly onFinish: () => void }) {
  const draft = useLoad(readDraft);
  const roles = useLoad(getRoleHypotheses);
  const conditions = useLoad(loadConditions);
  const count = roles.state === 'ready' ? roles.data.length : 0;
  return (
    <section className="st-card st-next st-done" aria-labelledby="st-next-t" aria-live="polite">
      <h2 id="st-next-t">Ваш опыт из резюме</h2>
      <p>
        {count > 0
          ? `По нему нашли ${pluralRu(count, ['роль', 'роли', 'ролей'])}, где вы подходите лучше всего, с зарплатой и вакансиями.`
          : 'По нему найдём роли, где вы подходите лучше всего, с зарплатой и вакансиями.'}
      </p>
      {draft.state === 'ready' && draft.data ? (
        <Read
          draft={draft.data}
          searchLocations={
            conditions.state === 'ready' ? conditions.data.conditions.geography.selected : []
          }
        />
      ) : null}
      <div className="st-act">
        <Link className="btn is-primary" to={buildNodePath('s10')} onClick={onFinish}>
          Показать роли
        </Link>
        <Link className="btn is-quiet" to={buildNodePath('p04')} onClick={onFinish}>
          Проверить опыт
        </Link>
      </div>
    </section>
  );
}
