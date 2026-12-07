// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount, type Mounted } from '../kit/testDom';
import { OfferTermsScreen } from '../offers/OfferTermsScreen';
import { DebriefScreen } from './DebriefScreen';
import { PrepScreen } from './PrepScreen';

const narrow = vi.hoisted(() => ({ value: true }));
const load = vi.hoisted(() => ({ data: null as unknown }));
vi.mock('../career/useNarrowScreen', () => ({ useNarrowScreen: () => narrow.value }));
vi.mock('../shell/ShellContext', () => ({
  useShell: () => ({ navigate: () => undefined }),
  useScreenChrome: () => undefined,
}));
vi.mock('../responses/data/useAsync', () => ({
  useAsync: () => ({
    state: { status: 'ready', data: load.data, error: '' },
    reload: () => undefined,
    replaceData: () => undefined,
  }),
}));
vi.mock('./PrepSteps', () => ({ PrepSteps: () => null }));
vi.mock('./MobileSectionTabs', () => ({ MobileSectionTabs: () => null }));

let view: Mounted | null = null;
afterEach(() => {
  view?.unmount();
  narrow.value = true;
  load.data = null;
});
const text = () => view!.container.textContent ?? '';

describe('пустые состояния на 390 по галерее макета', () => {
  it.each([
    ['подготовка', () => <PrepScreen responseId="nope" />],
    ['разбор', () => <DebriefScreen responseId="nope" />],
  ])('чужой отклик (%s): «Такого отклика нет.» без значка', (_name, screen) => {
    view = mount(screen());
    expect(text()).toContain('Такого отклика нет.');
    expect(text()).not.toContain('Интервью пока не назначено');
    expect(view.container.querySelector('.iv-plain svg')).toBeNull();
  });

  it('«next» без интервью остаётся «не назначено»', () => {
    view = mount(<PrepScreen responseId="next" />);
    expect(text()).toContain('Интервью пока не назначено');
  });

  it('оффера нет: обычный текст и кнопка «К офферам», на широком — прежняя строка', () => {
    load.data = { cards: [], rates: null };
    view = mount(<OfferTermsScreen offerId="nope" />);
    expect(view.container.querySelector('.iv-plain p')?.textContent).toBe('Такого оффера нет');
    expect(view.container.querySelector('.iv-plain a.btn')?.textContent).toBe('К офферам');
    view.unmount();
    narrow.value = false;
    view = mount(<OfferTermsScreen offerId="nope" />);
    expect(view.container.querySelector('.iv-plain')).toBeNull();
  });
});
