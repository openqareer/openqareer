// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import type { CandidateStatusState } from '../../../../shared/candidateStatus';
import type { ResumeDraft, ResumeStudioView } from '../../resume/resumeTypes';
import { mount, type Mounted } from '../kit/testDom';
import { ProfileMobile } from './ProfileMobile';

vi.mock('./ProfileMobileEmpty', () => ({ ProfileMobileEmpty: () => null }));
vi.mock('./ProfileMobileExperience', () => ({
  MobileExperience: () => null,
  MobileSkills: () => null,
}));
vi.mock('./ProfileMobileResumes', () => ({ MobileResumes: () => null }));
vi.mock('./ProfileMobileTop', () => ({
  Identity: () => null,
  ProfileTabsInline: () => null,
  SearchRoles: () => null,
  ResultsNudge: () => <p>Расскажите, чего вы добились на работе</p>,
}));

let view: Mounted | null = null;
afterEach(() => view?.unmount());

const status = { state: 'loading' } as unknown as { state: 'loading'; retry: () => void };
const terms = { state: 'loading' } as unknown as { state: 'loading'; retry: () => void };

function mountWith(bulletMemoryIds: readonly string[]) {
  const draft = {
    candidate: {},
    experience: [{ id: 'e1', bulletMemoryIds }],
  } as unknown as ResumeDraft;
  view = mount(
    <ProfileMobile
      view={{ draft } as unknown as ResumeStudioView}
      status={status as never as import('../today/useLoad').Load<CandidateStatusState>}
      terms={terms as never}
    />,
  );
}

it('макет G8: просьба о результатах стоит и при заполненных результатах', () => {
  mountWith(['m1']);
  expect(view!.container.textContent).toContain('Расскажите, чего вы добились');
});

it('макет G8: и без результатов', () => {
  mountWith([]);
  expect(view!.container.textContent).toContain('Расскажите, чего вы добились');
});
