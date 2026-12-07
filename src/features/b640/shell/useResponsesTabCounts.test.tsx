// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { listApplicationsPage } from '../../applications/applicationsApi';
import { mount, type Mounted } from '../kit/testDom';
import { getB640Offers } from '../offers/data/offersApi';
import { useResponsesTabCounts, withTabCounts } from './useResponsesTabCounts';

vi.mock('../../applications/applicationsApi', () => ({ listApplicationsPage: vi.fn() }));
vi.mock('../offers/data/offersApi', () => ({ getB640Offers: vi.fn() }));

const page = vi.mocked(listApplicationsPage);
const offers = vi.mocked(getB640Offers);

let view: Mounted | null = null;
afterEach(() => view?.unmount());

function Probe({ enabled }: { readonly enabled: boolean }) {
  return <output>{JSON.stringify(useResponsesTabCounts(enabled))}</output>;
}

async function read(enabled: boolean): Promise<unknown> {
  view = mount(<Probe enabled={enabled} />);
  await act(async () => undefined);
  return JSON.parse(view.container.querySelector('output')!.textContent ?? '');
}

describe('счётчики вкладок «Отклики · Интервью · Офферы»', () => {
  beforeEach(() => {
    page.mockReset().mockResolvedValue({ items: [], meta: { total: 14 } } as never);
    offers.mockReset().mockResolvedValue([{}] as never);
  });

  it('берёт числа из откликов и офферов', async () => {
    expect(await read(true)).toEqual({ o01: 14, o06: 1 });
  });

  it('на широком экране ничего не читает', async () => {
    expect(await read(false)).toEqual({});
    expect(page).not.toHaveBeenCalled();
    expect(offers).not.toHaveBeenCalled();
  });

  it('сбой чтения оставляет вкладку без числа', async () => {
    offers.mockRejectedValue(new Error('offline'));
    expect(await read(true)).toEqual({ o01: 14 });
  });

  it('ноль не показывается, вкладки не мутируются', () => {
    const tabs = [{ code: 'o01' }, { code: 'i01' }, { code: 'o06' }];
    expect(withTabCounts(tabs, { o01: 14, o06: 0 })).toEqual([
      { code: 'o01', count: 14 },
      { code: 'i01' },
      { code: 'o06' },
    ]);
    expect(tabs[0]).toEqual({ code: 'o01' });
  });
});
