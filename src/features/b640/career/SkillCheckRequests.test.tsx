// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, type Mounted } from '../kit/testDom';
import { nodeByCode } from '../routes';
import { SkillCheckScreen } from './SkillCheckScreen';

const api = vi.hoisted(() => ({
  getCandidateCampaign: vi.fn(),
  getCheckedRoles: vi.fn(),
  getCurrentRoleSkillAssessment: vi.fn(),
}));
vi.mock('../shell/ShellContext', () => ({
  useShell: () => ({ search: '', navigate: () => undefined }),
}));
vi.mock('../../coach/matchedVacancyApi', async (original) => ({
  ...(await original<object>()),
  getCandidateCampaign: api.getCandidateCampaign,
}));
vi.mock('../../skills/roleSkillAssessmentApi', async (original) => ({
  ...(await original<object>()),
  getCheckedRoles: api.getCheckedRoles,
  getCurrentRoleSkillAssessment: api.getCurrentRoleSkillAssessment,
}));

const roles = Array.from({ length: 15 }, (_, index) => `Роль ${index + 1}`);
let view: Mounted | null = null;

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  api.getCandidateCampaign.mockResolvedValue({ roles: { value: roles, origin: 'explicit' } });
  api.getCheckedRoles.mockResolvedValue([]);
  api.getCurrentRoleSkillAssessment.mockResolvedValue({
    state: 'insufficient_requirements',
    roleTitle: 'Роль 1',
    collecting: true,
  });
});
afterEach(() => {
  view?.unmount();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('B839: экран проверки навыков на 390', () => {
  it('один запрос статуса при открытии; остальные роли — кнопками без статусов', async () => {
    view = mount(<SkillCheckScreen node={nodeByCode('c04')!} />);
    await act(async () => undefined);
    await act(async () => undefined);
    expect(view.container.textContent).toContain('ещё собираются');
    const links = [...view.container.querySelectorAll('a')].filter((link) =>
      link.textContent?.startsWith('Проверить «'),
    );
    expect(links).toHaveLength(14);
    expect(api.getCurrentRoleSkillAssessment).toHaveBeenCalledTimes(1);
    expect(api.getCurrentRoleSkillAssessment.mock.calls[0]?.[0]).toBe('Роль 1');
  });
});
