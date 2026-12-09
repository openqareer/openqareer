// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import type { ResumeDraft, ResumeStudioView } from '../../resume/resumeTypes';
import { click, mount, type Mounted } from '../kit/testDom';
import { MobileResumes } from './ProfileMobileResumes';
import { SearchRoles } from './ProfileMobileTop';

vi.mock('../../coach/coachApi', () => ({ getConnections: async () => [] }));
vi.mock('../shell/Link', () => ({
  Link: ({ to, children }: { to: string; children: React.ReactNode }) => (
    <a href={to}>{children}</a>
  ),
}));
vi.mock('../shell/SecTabs', () => ({ SecTabs: () => null }));
vi.mock('./useSearchRoles', () => ({
  useRolesTotal: () => 260,
  rolesTotalLine: () => '260 вакансий за месяц по этим ролям',
  useNudgeLater: () => ({ later: true, dismiss: () => undefined }),
}));
vi.mock('./profileAsideApi', () => ({
  loadVersions: async () => ({
    total: 12,
    items: [1, 2, 3].map((n) => ({
      id: `v${n}`,
      title: `Под вакансию ${n}`,
      updatedAt: '2026-11-28T10:00:00.000Z',
    })),
  }),
}));
vi.mock('./RoleResumeActions', () => ({ RoleResumeActions: () => null }));
vi.mock('./ProfileLists', () => ({ ProfileLists: () => null }));
vi.mock('./CityRow', () => ({ CityRow: () => null }));

const ROLES = ['Роль А', 'Роль Б', 'Роль В', 'Роль Г', 'Роль Д'];
const terms = {
  state: 'ready',
  data: { roles: ROLES, titles: ROLES, role: ROLES[0], rows: [] },
  retry: () => undefined,
} as const;

let view: Mounted | null = null;
afterEach(() => view?.unmount());

const group = (label: string) =>
  view!.container.querySelector<HTMLElement>(`section[aria-label^="${label}"]`)!;
const rows = (label: string) =>
  [...group(label).querySelectorAll('li')].map((li) => li.textContent);
const more = (label: string) =>
  [...group(label).querySelectorAll('button')].find((b) => b.textContent?.startsWith('Ещё'))!;

it('B842: две роли поиска, «Ещё N» раскрывает остальные, «Своя роль» на месте', () => {
  view = mount(<SearchRoles terms={terms} />);
  expect(rows('Ищу работу как')).toEqual(['Роль А', 'Роль Б', 'Ещё 3', 'Своя роль']);
  click(more('Ищу работу как'));
  expect(rows('Ищу работу как')).toEqual([...ROLES, 'Своя роль']);
});

it('B842: два готовых резюме, «Ещё N», консультант; под вакансии — два и «Ещё 10»', async () => {
  view = mount(
    <MobileResumes
      view={{ reader: null } as ResumeStudioView}
      draft={{ candidate: {} } as ResumeDraft}
      terms={terms}
    />,
  );
  await act(async () => {});
  expect(rows('Готовые резюме')).toEqual([
    'Роль А',
    'Роль Б',
    'Ещё 3',
    'Улучшить с ИИ-консультантом',
  ]);
  expect(rows('Под вакансии')).toHaveLength(3);
  expect(rows('Под вакансии')[2]).toBe('Ещё 10');
  click(more('Готовые резюме'));
  expect(rows('Готовые резюме')).toHaveLength(ROLES.length + 1);
});
