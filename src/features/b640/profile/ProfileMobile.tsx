import type { CandidateStatusState } from '../../../../shared/candidateStatus';
import type { ResumeStudioView } from '../../resume/resumeTypes';
import type { Load } from '../today/useLoad';
import type { ProfileTerms } from './profileAsideApi';
import type { ProfileIncome } from './profileExtrasApi';
import { ProfileMobileEmpty } from './ProfileMobileEmpty';
import { MobileExperience, MobileSkills } from './ProfileMobileExperience';
import { MobileResumes } from './ProfileMobileResumes';
import { Identity, ProfileTabsInline, ResultsNudge, SearchRoles } from './ProfileMobileTop';
import './profile-390.css';

interface Props {
  readonly view: ResumeStudioView;
  readonly status: Load<CandidateStatusState>;
  readonly income: ProfileIncome | null;
  readonly terms: Load<ProfileTerms>;
}

/** s01 на 390 (макет G8): обзор — личность, карточки и группы ячеек. */
export function ProfileMobile({ view, status, income, terms }: Props) {
  const draft = view.draft;
  const noExperience = !draft || draft.experience.length === 0;
  // Образование и навыки без мест работы не прячем: их видно и можно править.
  if (!draft || (noExperience && !draft.education?.length && !draft.skills?.length)) {
    return <ProfileMobileEmpty />;
  }
  const noResults = draft.experience.some((entry) => entry.bulletMemoryIds.length === 0);
  return (
    <div className="pf-m">
      <Identity draft={draft} status={status} />
      <ProfileTabsInline />
      <SearchRoles terms={terms} />
      {noResults ? <ResultsNudge /> : null}
      {noExperience ? (
        <ProfileMobileEmpty />
      ) : (
        <MobileExperience view={view} draft={draft} income={income} />
      )}
      <MobileSkills draft={draft} />
      <MobileResumes view={view} draft={draft} terms={terms} />
    </div>
  );
}
