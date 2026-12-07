import type { CandidateSnapshot } from '../data/candidateStore';
import type { ConnectionCircleWorkplace } from '../domain/candidateCompanies';

/** Места работы из резюме — для общих с контактом компаний. */
export function resumeWorkplaces(snapshot: CandidateSnapshot): ConnectionCircleWorkplace[] {
  return (
    snapshot.resume?.draft.experience.flatMap((item) =>
      item.employer?.trim()
        ? [
            {
              companyName: item.employer.trim(),
              startDate: item.startDate ?? null,
              endDate: item.current ? null : (item.endDate ?? null),
            },
          ]
        : [],
    ) ?? []
  );
}
