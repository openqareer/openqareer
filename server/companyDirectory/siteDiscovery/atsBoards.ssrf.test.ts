import { describe, expect, it, vi } from 'vitest';
import { boardJobs, boardsFromHtml } from './atsBoards';

const answer = () => vi.fn<typeof fetch>(async () => new Response('', { status: 404 }));

describe('boardJobs: хост доски с чужой страницы не уводит запрос внутрь (SSRF)', () => {
  it.each(['eploy', 'catsone'] as const)('%s: внутренние хосты не запрашиваются', async (provider) => {
    for (const slug of ['localhost', '127.0.0.1', '10.0.0.5', '169.254.169.254', '192.168.1.1', 'db.internal']) {
      const fetchImpl = answer();
      expect(await boardJobs({ provider, slug }, fetchImpl), slug).toBe(-1);
      expect(fetchImpl, slug).not.toHaveBeenCalled();
    }
  });

  it.each([
    ['eploy', 'acme.eploy.net'],
    ['eploy', 'careers.eploy.co.uk'],
    ['catsone', 'acme.catsone.com'],
  ] as const)('%s: настоящая доска %s запрашивается', async (provider, slug) => {
    const fetchImpl = answer();
    await boardJobs({ provider, slug }, fetchImpl);
    expect(fetchImpl).toHaveBeenCalled();
    expect(new URL(String(fetchImpl.mock.calls[0]![0])).hostname).toBe(slug);
  });

  it('ссылка на внутренний адрес со страницы компании не даёт запроса', async () => {
    const found = boardsFromHtml('<a href="https://db.internal/live-jobs.xml">jobs</a>');
    for (const candidate of found) {
      const fetchImpl = answer();
      expect(await boardJobs(candidate, fetchImpl)).toBe(-1);
      expect(fetchImpl).not.toHaveBeenCalled();
    }
    expect(found.length).toBeGreaterThan(0);
  });
});
