// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount, type Mounted } from '../kit/testDom';
import { AcceptBlock } from './OfferTermsScreen';
import type { OfferCard } from './model/offerModel';

const narrow = vi.hoisted(() => ({ value: true }));
vi.mock('../career/useNarrowScreen', () => ({ useNarrowScreen: () => narrow.value }));
vi.mock('../shell/ShellContext', () => ({
  useShell: () => ({ navigate: () => undefined }),
  useScreenChrome: () => undefined,
}));

let view: Mounted | null = null;
afterEach(() => {
  view?.unmount();
  narrow.value = true;
});

const card = { applicationId: 'a' } as OfferCard;

describe('«Оффер принят?»', () => {
  it('390: подпись кнопки с запятой, как в макете', () => {
    view = mount(<AcceptBlock card={card} />);
    expect(view.container.querySelector('button')?.textContent).toBe(
      'Принял оффер, перейти в «Работаю»',
    );
  });

  it('широкий экран: подпись прежняя', () => {
    narrow.value = false;
    view = mount(<AcceptBlock card={card} />);
    expect(view.container.querySelector('button')?.textContent).toBe(
      'Принял оффер — перейти в «Работаю»',
    );
  });
});
