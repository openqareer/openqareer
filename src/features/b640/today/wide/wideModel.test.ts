import { describe, expect, it } from 'vitest';
import type { MatchedVacancyItem } from '../../../coach/cabinetTypes';
import type { ResumeDraft } from '../../../resume/resumeTypes';
import type { TodayQueueItem } from '../../../today/todayApi';
import { experienceTags, freshRows, promptFor, wideLead, wideRow } from './wideModel';

const letter: TodayQueueItem = {
  kind: 'candidate_turn',
  material: 'letter_draft',
  applicationId: 'a1',
  title: 'Операционный директор',
  company: 'Северный Терминал',
  eyebrow: null,
  dueAt: null,
  fit: null,
};

describe('wideLead', () => {
  it('называет почти готовый отклик словами макета', () => {
    expect(wideLead(letter)).toMatchObject({
      title: 'Отклик в «Северный Терминал» почти готов',
      label: 'Проверить и откликнуться',
      path: '/app/responses/a1/letter',
    });
  });
});

describe('wideRow', () => {
  it('одобренное письмо ждёт отклика', () => {
    expect(wideRow({ ...letter, material: 'cover_letter' }, 0)).toMatchObject({
      title: 'Отклик в «Северный Терминал»',
      sub: 'Письмо и резюме одобрены',
      label: 'Откликнуться',
    });
  });

  it('пост — черновик с кнопкой «Открыть пост»', () => {
    const post = { ...letter, kind: 'linkedin_post' as const, material: undefined };
    expect(wideRow({ ...post, applicationId: undefined, title: 'о запуске' }, 1)).toMatchObject({
      title: 'Пост о запуске',
      sub: 'Черновик готов',
      label: 'Открыть пост',
    });
  });
});

describe('promptFor', () => {
  const base = {
    searchRoles: [] as readonly string[],
    targetProfession: null,
    hasPlan: false,
    skipped: false,
  };

  it('спрашивает по статусу, пока ответа нет', () => {
    expect(promptFor({ ...base, status: 'job_search' })).toBe('role');
    expect(promptFor({ ...base, status: 'choosing_role' })).toBe('roles');
    expect(promptFor({ ...base, status: 'changing_profession' })).toBe('switch');
    expect(promptFor({ ...base, status: 'working' })).toBe('goal');
    expect(promptFor({ ...base, status: 'looking' })).toBeNull();
  });

  it('не спрашивает после ответа и после «Пропустить»', () => {
    expect(promptFor({ ...base, status: 'job_search', searchRoles: ['COO'] })).toBeNull();
    expect(promptFor({ ...base, status: 'job_search', searchRoles: null })).toBeNull();
    expect(promptFor({ ...base, status: 'working', hasPlan: true })).toBeNull();
    expect(promptFor({ ...base, status: 'working', skipped: true })).toBeNull();
  });
});

describe('experienceTags', () => {
  it('два последних места с годами', () => {
    const draft = {
      experience: [
        { title: 'Проектный офис', employer: 'Норд Строй', startDate: '2018-01', current: true },
        { title: 'Закупки', startDate: '2011-01', endDate: '2018-01', current: false },
        { title: 'Третье', current: false },
      ],
    } as unknown as ResumeDraft;
    expect(experienceTags(draft, new Date('2026-01-15'))).toEqual([
      'Проектный офис, «Норд Строй» · 8 лет',
      'Закупки · 7 лет',
    ]);
  });
});

describe('freshRows', () => {
  const item = (id: string, firstObservedAt: string) =>
    ({ cluster: { id, firstObservedAt } }) as unknown as MatchedVacancyItem;
  const now = new Date('2026-12-07T12:00:00Z');

  it('берёт вакансии недели, а без них — первые строки подборки', () => {
    const old = item('old', '2026-10-01T00:00:00Z');
    const fresh = item('new', '2026-12-05T00:00:00Z');
    expect(freshRows([old, fresh], now)).toEqual([fresh]);
    expect(freshRows([old], now)).toEqual([old]);
  });
});
