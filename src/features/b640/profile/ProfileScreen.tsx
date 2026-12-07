import { useEffect } from 'react';
import { pluralRu } from '../../../../shared/pluralRu';
import type { CandidateStatusState } from '../../../../shared/candidateStatus';
import { useCandidateMediaSrc } from '../../resume/candidateMediaSrc';
import { initialsFor } from '../../shell/accountIdentity';
import { getResumeStudio } from '../../resume/resumeApi';
import type { ResumeDraft, ResumeStudioView } from '../../resume/resumeTypes';
import { Button, Icon, Link, useIsMobile } from '../kit';
import { buildNodePath, type B640Node } from '../routes';
import { useLoad, type Load } from '../today/useLoad';
import { experienceSummary, headLine, jobRow, statementsOf } from './profileModel';
import { JobList, ProfileSection } from './ProfileSections';
import { ProfileLists } from './ProfileLists';
import { PROFILE_CHANGED } from './ExperienceEditScreen';
import { IncomeRows } from './IncomeRows';
import { questionCount } from './partTwoModel';
import './profile.css';
import { CityRow } from './CityRow';
import { getIncome, type ProfileIncome } from './profileExtrasApi';
import { getStatus } from './statusChoice';
import { ProfileAside } from './ProfileAside';
import { ProfileMobile } from './ProfileMobile';
import { loadTerms, type ProfileTerms } from './profileAsideApi';

export function loadProfile(): Promise<ResumeStudioView> {
  return getResumeStudio();
}

function Head({ draft }: { readonly draft: ResumeDraft }) {
  const name = draft.candidate.fullName?.trim();
  const role = headLine(draft);
  const photo = useCandidateMediaSrc(draft.candidate.photoMediaId);
  return (
    <section className="phead col-wide" aria-labelledby="ph-name">
      <div className="phead-pic">
        {photo ? (
          <img className="phead-photo" src={photo} alt="Фото профиля" width={72} height={72} />
        ) : (
          // Без фото круг 72 с инициалами: шапка стоит по фото, как в макете (B645 s01).
          <span className="phead-ini" aria-hidden="true">
            {initialsFor(name)}
          </span>
        )}
      </div>
      <div className="phead-main">
        <h2 className="phead-name" id="ph-name">
          {name || 'Имя не указано'}
        </h2>
        {role ? <p className="phead-role">{role}</p> : null}
        <CityRow draft={draft} />
      </div>
      <Link className="icon-btn" to={buildNodePath('p08')} aria-label="Изменить фото">
        <Icon name="edit" />
      </Link>
    </section>
  );
}

/** Статус кандидата и переход к его смене. Пока статус читается, блока нет. */
function StatusRow({ status }: { readonly status: Load<CandidateStatusState> }) {
  if (status.state !== 'ready') return null;
  return (
    <section className="status status-slim col-wide" aria-labelledby="st-now">
      <span className="status-ico">
        <Icon name="compass" />
      </span>
      <div className="status-main">
        <div className="eyebrow">Статус</div>
        <div className="status-now" id="st-now">
          {status.data.current.title}
        </div>
      </div>
      <Link className="btn" to={buildNodePath('s02')}>
        <Icon name="edit" />
        Сменить
      </Link>
    </section>
  );
}

interface ExperienceProps {
  readonly view: ResumeStudioView;
  readonly draft: ResumeDraft;
  /** Доход и ожидания; `null` — не прочитаны, строк нет. */
  readonly income: ProfileIncome | null;
}

function Experience({ view, draft, income }: ExperienceProps) {
  const statements = statementsOf(view);
  const jobs = draft.experience.map((entry) => jobRow(entry, statements));
  return (
    <ProfileSection
      id="sec-exp"
      title="Мой опыт"
      open
      count={experienceSummary(draft.experience, new Date())}
    >
      <div className="actions exp-check">
        <Link
          className="row-act"
          to={buildNodePath('p06')}
          aria-label="Посмотреть, как мы прочитали профиль"
        >
          <Icon name="eye" />
          Как мы прочитали
        </Link>
        <RefineLink count={questionCount(draft)} />
      </div>
      {jobs.length > 0 ? (
        <JobList jobs={jobs} firstExtra={income ? <IncomeRows initial={income} /> : undefined} />
      ) : (
        <p className="mod-text">Мест работы пока нет</p>
      )}
    </ProfileSection>
  );
}

/** «Уточнить · 1 вопрос»: число вопросов о профиле, как в макете; без вопросов — «Уточнить». */
function RefineLink({ count }: { readonly count: number }) {
  const label =
    count > 0 ? `Уточнить · ${pluralRu(count, ['вопрос', 'вопроса', 'вопросов'])}` : 'Уточнить';
  return (
    <Link
      className="row-act"
      to={buildNodePath('p09')}
      aria-label={label.replace('Уточнить', 'Уточнить профиль')}
    >
      <Icon name="target" />
      {label}
    </Link>
  );
}

function EmptyProfile() {
  return (
    <div className="col">
      <section className="lead" aria-labelledby="pf-empty">
        <h2 className="lead-title" id="pf-empty">
          Профиль пока пуст
        </h2>
        <div className="actions">
          <Link className="btn" to={buildNodePath('p04')}>
            <Icon name="plus" />
            Добавить опыт
          </Link>
        </div>
      </section>
    </div>
  );
}

interface FilledProps extends ExperienceProps {
  readonly terms: Load<ProfileTerms>;
}

function Filled({ view, draft, income, terms }: FilledProps) {
  return (
    <>
      <div className="col">
        <Experience view={view} draft={draft} income={income} />
        <ProfileLists draft={draft} />
      </div>
      <ProfileAside draft={draft} terms={terms} />
    </>
  );
}

function LoadState({ state, onRetry }: { readonly state: string; readonly onRetry: () => void }) {
  if (state === 'loading') {
    return (
      <p className="ls-state col-wide" role="status">
        <span>Загружаем профиль…</span>
      </p>
    );
  }
  if (state !== 'error') return null;
  return (
    <div className="c12-alert col-wide" role="alert">
      <Icon name="warn" />
      <div>
        <p className="c12-alert-t">Профиль не загрузился</p>
      </div>
      <Button size="sm" icon="repeat" onClick={onRetry}>
        Повторить
      </Button>
    </div>
  );
}

/** s01 «Профиль»: шапка, статус, опыт и разделы-списки; справа условия, связи, вопросы и резюме. */
export function ProfileScreen({ node }: { readonly node: B640Node }) {
  const profile = useLoad(loadProfile);
  const status = useLoad(getStatus);
  const income = useLoad(getIncome);
  const terms = useLoad(loadTerms);
  const mobile = useIsMobile();
  const reload = profile.retry;
  // Правку отменили из тоста, пока профиль открыт: показываем, что на сервере.
  useEffect(() => {
    window.addEventListener(PROFILE_CHANGED, reload);
    return () => window.removeEventListener(PROFILE_CHANGED, reload);
  }, [reload]);
  const draft = profile.state === 'ready' ? profile.data.draft : null;
  return (
    <div className="page two" data-b640-node={node.code} data-b640-section={node.section}>
      <LoadState state={profile.state} onRetry={reload} />
      {profile.state === 'ready' && mobile ? (
        <ProfileMobile
          view={profile.data}
          status={status}
          income={income.state === 'ready' ? income.data : null}
          terms={terms}
        />
      ) : null}
      {profile.state === 'ready' && !mobile ? (
        <>
          {draft ? <Head draft={draft} /> : null}
          <StatusRow status={status} />
          {draft ? (
            <Filled
              view={profile.data}
              draft={draft}
              income={income.state === 'ready' ? income.data : null}
              terms={terms}
            />
          ) : (
            <EmptyProfile />
          )}
        </>
      ) : null}
    </div>
  );
}
