// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { mount, type Mounted } from '../kit/testDom';
import { DebriefWays } from './DebriefWays';

const desktop = vi.hoisted(() => ({ inApp: false }));
vi.mock('../../../services/desktop/desktopBridge', () => ({
  isTauriEnvironment: () => desktop.inApp,
}));

vi.mock('../shell/ShellContext', () => ({ useShell: () => ({ navigate: vi.fn() }) }));

const screen = vi.hoisted(() => ({ narrow: false }));
vi.mock('../career/useNarrowScreen', () => ({ useNarrowScreen: () => screen.narrow }));

let view: Mounted | null = null;
afterEach(() => {
  view?.unmount();
  screen.narrow = false;
});
const labels = () =>
  Array.from(view!.container.querySelectorAll('a,button')).map((node) => node.textContent?.trim());

it('в вебе с записью: загрузка, своими словами и ссылка на приложение', () => {
  desktop.inApp = false;
  view = mount(<DebriefWays responseId="r1" recording />);
  expect(labels()).toEqual(['Загрузить запись', 'Своими словами', 'Записать в приложении']);
  expect(view.container.querySelector('a[download]')).not.toBeNull();
});

it('в .app с записью: три способа', () => {
  desktop.inApp = true;
  view = mount(<DebriefWays responseId="r1" recording />);
  expect(labels()).toEqual(['Записать в приложении', 'Загрузить запись', 'Своими словами']);
});

it('без флага записи остаются только заметки своими словами', () => {
  desktop.inApp = false;
  view = mount(<DebriefWays responseId="r1" recording={false} />);
  expect(labels()).toEqual(['Своими словами']);
});

it('в .app на 390 с готовой записью: разобрать, загрузить файл, своими словами', () => {
  desktop.inApp = true;
  screen.narrow = true;
  const onAnalyze = vi.fn();
  view = mount(<DebriefWays responseId="r1" recording onAnalyze={onAnalyze} />);
  expect(labels()).toEqual(['Разобрать запись', 'Загрузить файл', 'Рассказать своими словами']);
  act(() => view!.container.querySelector('button')!.click());
  expect(onAnalyze).toHaveBeenCalledTimes(1);
});

it('в .app на широком экране готовая запись не меняет набор', () => {
  desktop.inApp = true;
  view = mount(<DebriefWays responseId="r1" recording onAnalyze={vi.fn()} />);
  expect(labels()).toEqual(['Записать в приложении', 'Загрузить запись', 'Своими словами']);
});
