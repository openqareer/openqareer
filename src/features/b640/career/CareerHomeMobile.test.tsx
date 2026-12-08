// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CampaignMetaView } from '../../coach/matchedVacancyApi';
import { clearSectionCache } from '../../shell/sectionCache';
import { click, mount, type Mounted } from '../kit/testDom';
import { nodeByCode } from '../routes';
import * as api from './careerApi';
import { RolesView } from './RolesScreen';
import type { RoleRow } from './rolesModel';

vi.mock('../shell/ShellContext', () => ({
  useShell: () => ({ search: '', navigate: () => undefined }),
}));
vi.mock('./careerApi', () => ({
  loadCampaign: vi.fn(),
  loadRoles: vi.fn(),
  loadSkillStrip: vi.fn(),
  loadSkillStripFirst: vi.fn(),
}));
vi.mock('./conditionsApi', () => ({ loadConditions: vi.fn().mockRejectedValue(new Error('нет')) }));

const titles = Array.from({ length: 15 }, (_, index) => `Роль ${index + 1}`);
const campaign = { roles: { value: titles, origin: 'user' } } as unknown as CampaignMetaView;
const row = (title: string, wage: string | null) =>
  ({
    id: title,
    title,
    label: title,
    origin: 'profile',
    wage,
    wageNote: '',
    vacancies: 41,
  }) as unknown as RoleRow;
const rows = [
  row('Первая', '200–280 тыс. ₽'),
  row('Вторая', null),
  row('Третья', '180–260 тыс. ₽'),
  row('Четвёртая', null),
];

let view: Mounted | null = null;
beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  vi.mocked(api.loadCampaign).mockResolvedValue(campaign);
  vi.mocked(api.loadRoles).mockResolvedValue({ rows, searchTitles: titles, campaign });
  vi.mocked(api.loadSkillStripFirst).mockResolvedValue({ questions: 5, role: 'Роль 1' });
});
afterEach(() => {
  view?.unmount();
  clearSectionCache();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const render = async () => {
  view = mount(<RolesView node={nodeByCode('s09')!} />);
  await act(async () => undefined);
  return view.container;
};
const button = (page: HTMLElement, text: string) =>
  [...page.querySelectorAll('button')].find((item) => item.textContent === text) ?? null;

describe('B839: главный экран «Карьера» на 390', () => {
  it('две плитки ролей и «Ещё 13 ролей», раскрывающая остальные', async () => {
    const page = await render();
    expect(page.querySelectorAll('.cr-role-l li')).toHaveLength(2);
    click(button(page, 'Ещё 13 ролей'));
    expect(page.querySelectorAll('.cr-role-l li')).toHaveLength(15);
    expect(button(page, 'Сменить роли')).not.toBeNull();
  });

  it('строка роли по опыту: название и вилка, без числа вакансий; без вилки — пусто', async () => {
    const page = await render();
    const lines = [...page.querySelectorAll('.c9-acc summary')];
    expect(lines.map((line) => line.textContent)).toEqual([
      'Первая200–280 тыс. ₽',
      'Вторая',
      'Третья180–260 тыс. ₽',
    ]);
    expect(button(page, 'Ещё 1 роль')).not.toBeNull();
  });

  it('условия — две строки-ссылки, без «Изменить» и «Релокация»', async () => {
    const page = await render();
    const links = [...page.querySelectorAll('[aria-labelledby="cond-title"] a')];
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/app/career?view=conditions',
      '/app/career/relocation',
    ]);
    expect(page.textContent).not.toContain('Релокация');
    expect(links[1]?.textContent).toContain('Другой город или страна');
  });

  it('проверка навыков — одна строка, один лёгкий загрузчик, крестик на месте', async () => {
    const page = await render();
    const strip = page.querySelector('.sk-strip')!;
    expect(strip.querySelectorAll('a')).toHaveLength(1);
    expect(strip.querySelector('a')?.textContent).toBe(
      '5 вопросов по роли. Подтверждённые навыки работодатель увидит в вашем резюме.',
    );
    expect(strip.querySelector('[aria-label="Скрыть предложение"]')).not.toBeNull();
    expect(api.loadSkillStrip).not.toHaveBeenCalled();
  });
});
