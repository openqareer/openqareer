import type { CandidateStatusState } from '../../../../shared/candidateStatus';
import type { ResumeStudioView } from '../../resume/resumeTypes';
import type { Load } from '../today/useLoad';
import { DesktopAside } from './DesktopAside';
import { DesktopEmpty } from './DesktopEmpty';
import { DesktopExperience } from './DesktopExperience';
import { DesktopHead, DesktopNudge } from './DesktopHead';
import { PlaceNew } from './DesktopPlaceForm';
import { DesktopRest } from './DesktopRest';
import { NEW_ENTRY_ID } from './newExperience';
import type { ProfileTerms } from './profileAsideApi';
import type { ProfileIncome } from './profileExtrasApi';
import './my-experience.css';

interface Props {
  readonly view: ResumeStudioView;
  readonly status: Load<CandidateStatusState>;
  readonly income: ProfileIncome | null;
  readonly terms: Load<ProfileTerms>;
  readonly editId?: string;
  readonly educationId?: string;
}

/** s01 на 1440 (макет B813 v2, g08): шапка с ролями, опыт и резюме в двух колонках. */
export function ProfileDesktop(props: Props) {
  const { view, status, income, terms, editId, educationId } = props;
  const draft = view.draft;
  // Образование и навыки без мест работы не прячем: их видно и можно править.
  if (
    !draft ||
    (draft.experience.length === 0 && !draft.education?.length && !draft.skills?.length)
  ) {
    // «Заполнить вручную» при пустом профиле: форма вместо приглашения.
    return editId === NEW_ENTRY_ID ? (
      <section className="card" aria-label="Опыт">
        <PlaceNew />
      </section>
    ) : (
      <DesktopEmpty />
    );
  }
  return (
    <>
      <DesktopHead draft={draft} status={status} terms={terms} />
      <DesktopNudge draft={draft} />
      <div className="prof is-me">
        <div>
          <DesktopExperience view={view} draft={draft} income={income} editId={editId} />
          <DesktopRest draft={draft} educationId={educationId} />
        </div>
        <DesktopAside view={view} draft={draft} terms={terms} />
      </div>
    </>
  );
}
