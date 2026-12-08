// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { click, mount, type Mounted } from '../kit/testDom';
import { ConnectionImportToggle } from './ConnectionImportToggle';

const api = vi.hoisted(() => ({ setConnectionImportProfile: vi.fn() }));
vi.mock('./importProfileApi', () => api);

let view: Mounted | null = null;
beforeEach(() => vi.clearAllMocks());
afterEach(() => {
  view?.unmount();
  view = null;
  document.body.innerHTML = '';
});

const settle = () => act(async () => await new Promise((resolve) => setTimeout(resolve, 0)));
const render = (platform: 'hh' | 'linkedin', enabled?: boolean) => {
  view = mount(<ConnectionImportToggle platform={platform} enabled={enabled} />);
  return view.container.querySelector<HTMLInputElement>('input[role="switch"]')!;
};

describe('g34: «Импортировать данные» в строке площадки', () => {
  it('подпись по площадке; по умолчанию включён; нажатие сохраняется', async () => {
    api.setConnectionImportProfile.mockResolvedValue(undefined);
    const input = render('hh');
    expect(input.closest('label')?.textContent).toBe('Импортировать данные из резюме');
    expect(input.checked).toBe(true);
    click(input);
    await settle();
    expect(api.setConnectionImportProfile).toHaveBeenCalledWith('hh', false);
    expect(input.checked).toBe(false);
  });

  it('не сохранилось — значение возвращается и видна строка ошибки', async () => {
    api.setConnectionImportProfile.mockRejectedValue(new Error('сеть'));
    const input = render('linkedin', false);
    expect(input.closest('label')?.textContent).toBe('Импортировать данные из профиля');
    click(input);
    await settle();
    expect(input.checked).toBe(false);
    expect(view!.container.textContent).toContain('Не сохранилось');
  });
});
