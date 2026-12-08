import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getFirstListPage, getSortedMatchedPage } from '../b640Api';
import { readSelectionTotal } from './selectionCount';
import { SERVER_SORT } from './sortModel';

/** B839: условие переезда просит только список «Вакансий», где виден его чип. */
const urls = vi.hoisted(() => [] as string[]);
vi.mock('../../../coach/apiClient', async (original) => ({
  ...(await original<object>()),
  apiFetch: async (url: string) => {
    urls.push(url);
    return new Response(JSON.stringify({ data: [], meta: { total: 0 } }), { status: 200 });
  },
}));

const asked = () => new URL(urls.at(-1)!, 'http://x').searchParams.get('relocationHelp');

beforeEach(() => {
  urls.length = 0;
});

describe('relocationHelp в запросах подборки', () => {
  it('список «Вакансий» просит: первая порция и следующие', async () => {
    await getFirstListPage(new AbortController().signal);
    expect(asked()).toBe('1');
    await getSortedMatchedPage(SERVER_SORT, [], 20, undefined, null, null, true);
    expect(asked()).toBe('1');
  });

  it('числа на «Сегодня», в «Профиле» и «Карьере» — без него', async () => {
    await readSelectionTotal(['Архитектор']);
    expect(urls).toHaveLength(1);
    expect(asked()).toBeNull();
  });
});
