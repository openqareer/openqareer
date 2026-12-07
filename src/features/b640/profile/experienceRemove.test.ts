import { describe, expect, it } from 'vitest';
import type { ResumeDraft, ResumeExperienceInput } from '../../resume/resumeTypes';
import { insertEntry, removeEntry } from './experienceRemove';

const entry = (id: string) => ({ id }) as ResumeExperienceInput;
const draft = { experience: [entry('a'), entry('b'), entry('c')] } as unknown as ResumeDraft;
const ids = (value: ResumeDraft) => value.experience.map((item) => item.id);

describe('B842: «Удалить место работы»', () => {
  it('убирает одну запись и не трогает исходный черновик', () => {
    expect(ids(removeEntry(draft, 'b'))).toEqual(['a', 'c']);
    expect(ids(draft)).toEqual(['a', 'b', 'c']);
  });

  it('«Отменить» возвращает запись на прежнее место', () => {
    expect(ids(insertEntry(removeEntry(draft, 'b'), entry('b'), 1))).toEqual(['a', 'b', 'c']);
  });

  it('повторная вставка не двоит запись', () => {
    expect(ids(insertEntry(draft, entry('b'), 1))).toEqual(['a', 'b', 'c']);
  });
});
