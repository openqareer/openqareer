import type { ResumeDraft, ResumeExperienceInput } from '../../resume/resumeTypes';

export function removeEntry(draft: ResumeDraft, entryId: string): ResumeDraft {
  return { ...draft, experience: draft.experience.filter((entry) => entry.id !== entryId) };
}

/** Запись возвращается на прежнее место; уже вернувшаяся не добавляется второй раз. */
export function insertEntry(
  draft: ResumeDraft,
  original: ResumeExperienceInput,
  index: number,
): ResumeDraft {
  if (draft.experience.some((entry) => entry.id === original.id)) return draft;
  const experience = [
    ...draft.experience.slice(0, index),
    original,
    ...draft.experience.slice(index),
  ];
  return { ...draft, experience };
}
