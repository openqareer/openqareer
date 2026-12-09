import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { COMPANY_DIRECTORY_MIGRATION } from '../../data/companyDirectorySchema';
import { PLACEMENT_TABLES } from '../placement/placementSchema';
import {
  cardOfPageData,
  companyLinkedin,
  slugsOfSitemap,
  withoutFreehireTracking,
} from './freehirePages';
import { FreehirePagesClient } from './freehirePagesClient';
import { boardsOfCard } from './freehireImport';
import {
  employerJobSite,
  readPagesState,
  retryFreehirePageFailuresTick,
  runFreehirePagesLoop,
  runPagesTick,
} from './freehirePagesSchedule';
import {
  initializeFreehirePagesShardState,
  readFreehirePageFailureCounts,
  readFreehirePageFailureSamples,
} from './freehirePagesShardState';

// Shape of a real `/companies/amazon/__data.json` (11.11), trimmed.
const AMAZON = {
  type: 'data',
  nodes: [
    { type: 'data', data: [{ user: 1 }, null] },
    {
      type: 'data',
      data: [
        { company: 1, initial: 9, slug: 2 },
        { slug: 2, name: 3, company_info: 4 },
        'amazon',
        'Amazon',
        { website: 5, linkedin: 6, twitter: 7, ceo: 8 },
        'aboutamazon.com',
        'https://www.linkedin.com/company/amazon',
        'https://twitter.com/amazon',
        'Andy Jassy',
        { items: 10 },
        [11, 14],
        { source: 12, url: 13 },
        'amazon',
        'https://www.amazon.jobs/en/jobs/10601723/sr-sde?utm_source=freehire.me',
        { source: 12, url: 15 },
        'https://jobs.lever.co/amazon-leo/abc?utm_source=freehire.me&lang=en',
      ],
    },
  ],
};

function companyPagePayload(
  name: string,
  jobs: Array<{ source: string; url?: string; applyUrl?: string }>,
  total: number,
): unknown {
  const data: unknown[] = [
    { company: 1, initial: 3 },
    { name: 2, company_info: 4 },
    name,
    { items: 5, total: 6 },
    {},
    [],
    total,
  ];
  const itemRefs: number[] = [];
  for (const job of jobs) {
    const index = data.length;
    data.push(null);
    const entry: Record<string, number> = { source: index + 1, company_slug: index + 2 };
    data[index + 1] = job.source;
    data[index + 2] = 'acme';
    let next = index + 3;
    if (job.url) {
      entry.url = next;
      data[next] = job.url;
      next += 1;
    }
    if (job.applyUrl) {
      entry.apply_url = next;
      data[next] = job.applyUrl;
    }
    data[index] = entry;
    itemRefs.push(index);
  }
  data[5] = itemRefs;
  return { nodes: [{ data: [{ user: 1 }, null] }, { data }] };
}

describe('B645 freehire pages', () => {
  it('reads company slugs from a sitemap shard', () => {
    const xml =
      '<urlset><url><loc>https://freehire.me/companies/amazon</loc></url><url><loc>https://freehire.me/jobs/x</loc></url><url><loc>https://freehire.me/companies/0011-miele</loc></url></urlset>';
    expect(slugsOfSitemap(xml)).toEqual(['amazon', '0011-miele']);
  });

  it('decodes the SvelteKit page data into a card without freehire tracking', () => {
    const card = cardOfPageData('amazon', AMAZON)!;
    expect(card.name).toBe('Amazon');
    expect(card.website).toBe('aboutamazon.com');
    expect(card.linkedin).toBe('https://www.linkedin.com/company/amazon');
    expect(card.profiles).toEqual({ twitter: 'https://twitter.com/amazon' });
    expect(card.jobs.map((j) => j.url)).toEqual([
      'https://www.amazon.jobs/en/jobs/10601723/sr-sde',
      'https://jobs.lever.co/amazon-leo/abc?lang=en',
    ]);
    expect(cardOfPageData('x', { nodes: [{ data: [{ user: 1 }] }] })).toBeNull();
  });

  it('keeps only LinkedIn company pages', () => {
    expect(companyLinkedin('https://linkedin.com/company/Acme-Inc/about')).toBe(
      'https://www.linkedin.com/company/acme-inc',
    );
    expect(companyLinkedin('https://www.linkedin.com/in/someone')).toBeNull();
    expect(withoutFreehireTracking('not a url')).toBe('not a url');
  });

  it('takes the employer own jobs domain, not ATS or aggregators', () => {
    const card = (name: string, url: string) => ({
      slug: name.toLowerCase(),
      name,
      website: null,
      linkedin: null,
      profiles: {},
      jobs: [{ source: '', url }],
    });
    expect(employerJobSite(card('Amazon', 'https://www.amazon.jobs/en/jobs/1'))).toEqual({
      origin: 'https://www.amazon.jobs/',
      careers: 'https://www.amazon.jobs/',
    });
    expect(employerJobSite(card('Acme Inc.', 'https://acme.com/careers/12'))).toEqual({
      origin: 'https://acme.com/',
      careers: 'https://acme.com/careers',
    });
    expect(employerJobSite(card('Acme', 'https://careers.acme.com/x/1'))?.origin).toBe(
      'https://careers.acme.com/',
    );
    expect(employerJobSite(card('Acme', 'https://jobs.lever.co/acme/1'))).toBeNull();
    expect(employerJobSite(card('Acme', 'https://recruitingbypaycor.com/acme/1'))).toBeNull();
    expect(employerJobSite(card('Acme', 'https://nl.whatjobs.com/acme'))).toBeNull();
  });

  it('stages direct sources, keeps them out of the live directory, and starts the next pass', async () => {
    const db = new DatabaseSync(':memory:');
    db.exec(COMPANY_DIRECTORY_MIGRATION);
    db.exec('ALTER TABLE company_directory ADD COLUMN evidence TEXT');
    const responses: Record<string, unknown> = {
      '/sitemap-companies.xml?offset=0':
        '<loc>https://freehire.me/companies/amazon</loc><loc>https://freehire.me/companies/gone</loc>',
      '/companies/amazon/__data.json': JSON.stringify(AMAZON),
    };
    const fetchImpl = (async (url: string) => {
      const body = responses[new URL(url).pathname + new URL(url).search];
      return {
        status: body ? 200 : 404,
        headers: new Headers(),
        text: async () => body,
      } as unknown as Response;
    }) as typeof fetch;
    const client = new FreehirePagesClient(
      fetchImpl,
      async () => {},
      () => 0,
    );
    const pass = {};
    readPagesState(db);
    const legacyDone = new Date('2026-11-13T04:49:00Z').toISOString();
    db.prepare('INSERT INTO freehire_pages_state VALUES (1, ?, ?)').run(
      JSON.stringify({ shard: 530_000, done: legacyDone }),
      legacyDone,
    );
    const first = await runPagesTick(db, client, pass, () => new Date(legacyDone));
    expect(first.read).toBe(2);
    const row = db
      .prepare("SELECT evidence FROM freehire_company_source_candidates WHERE slug = 'amazon'")
      .get() as { evidence: string };
    expect(JSON.parse(row.evidence)).toMatchObject({
      website: 'aboutamazon.com',
      linkedin: 'https://www.linkedin.com/company/amazon',
      careers: 'https://www.amazon.jobs/',
      employerSite: { origin: 'https://www.amazon.jobs/' },
      boards: [{ provider: 'lever', slug: 'amazon-leo' }],
    });
    expect(db.prepare('SELECT count(*) AS count FROM company_directory').get()).toMatchObject({
      count: 0,
    });
    expect(readPagesState(db)).toMatchObject({
      shard: 0,
      index: 2,
      read: 2,
      linkedin: 1,
      skipped: 1,
    });
    // shard exhausted → next shard; empty shard → done
    expect((await runPagesTick(db, client, pass)).state.shard).toBe(10_000);
    const completedAt = new Date('2026-11-13T04:50:32Z');
    const at = (elapsed: number) => () => new Date(completedAt.getTime() + elapsed);
    const week = 7 * 24 * 60 * 60 * 1000;
    const finished = await runPagesTick(db, client, pass, at(0));
    expect(finished.state.done).toBe(completedAt.toISOString());
    expect(await runPagesTick(db, client, {}, at(week - 1))).toEqual(finished);
    const refreshed = await runPagesTick(db, client, {}, at(week));
    expect(refreshed).toMatchObject({ read: 2, state: { shard: 0, index: 2, read: 2 } });
    expect(refreshed.state.done).toBeUndefined();
  });

  it('keeps worker shard ranges disjoint and restart assignments stable', async () => {
    const db = new DatabaseSync(':memory:');
    const start = new Date('2026-12-08T00:00:00Z');
    const worklist = {
      planSha256: 'a'.repeat(64),
      planCount: 4,
      inputSha256: 'b'.repeat(64),
      inputCount: 1,
    };
    const state = initializeFreehirePagesShardState(db, 1, 4, worklist, start);
    expect(state).toMatchObject({ shard: 10_000, shardWorkerId: 1, shardWorkerCount: 4 });
    expect(initializeFreehirePagesShardState(db, 1, 4, worklist, start)).toMatchObject(state);
    expect(() => initializeFreehirePagesShardState(db, 2, 4, worklist, start)).toThrow(
      'FreeHire shard DB belongs to a different worker assignment',
    );

    const responses: Record<string, unknown> = {
      '/sitemap-companies.xml?offset=10000': '<loc>https://freehire.me/companies/removed</loc>',
    };
    const fetchImpl = (async (url: string) => {
      const request = new URL(url);
      const body = responses[request.pathname + request.search];
      return {
        status: body ? 200 : 404,
        headers: new Headers(),
        text: async () => body,
      } as unknown as Response;
    }) as typeof fetch;
    const client = new FreehirePagesClient(
      fetchImpl,
      async () => {},
      () => 0,
    );
    const pass = { applyUrlBackfill: true, shardStep: 40_000, batchSize: 10, inFlight: 1 };

    const page = await runPagesTick(db, client, pass, () => start);
    expect(page.state).toMatchObject({ shard: 10_000, index: 1, shardWorkerId: 1 });
    const advanced = await runPagesTick(db, client, pass, () => start);
    expect(advanced.state).toMatchObject({ shard: 50_000, index: 0 });
  });

  it('records exhausted pages and clears them after a successful retry', async () => {
    const db = new DatabaseSync(':memory:');
    db.exec(`CREATE TABLE freehire_company_page_failures (
      slug TEXT PRIMARY KEY,
      attempts INTEGER NOT NULL CHECK (attempts > 0),
      last_attempt_at TEXT NOT NULL
    ) STRICT`);
    let pageAvailable = false;
    const fetchImpl = (async (url: string) => {
      const request = new URL(url);
      if (request.pathname === '/sitemap-companies.xml')
        return {
          status: 200,
          headers: new Headers(),
          text: async () => '<loc>https://freehire.me/companies/amazon</loc>',
        } as unknown as Response;
      return pageAvailable
        ? ({
            status: 200,
            headers: new Headers(),
            text: async () => JSON.stringify(AMAZON),
          } as unknown as Response)
        : ({ status: 503, headers: new Headers(), text: async () => '' } as unknown as Response);
    }) as typeof fetch;
    const client = new FreehirePagesClient(
      fetchImpl,
      async () => {},
      () => 0,
    );
    const initial = await runPagesTick(
      db,
      client,
      { applyUrlBackfill: true },
      () => new Date('2026-12-08T00:00:00Z'),
    );
    expect(initial.state.failed).toBe(1);
    expect(readFreehirePageFailureCounts(db)).toEqual({ remaining: 1, retryable: 1 });
    expect(readFreehirePageFailureSamples(db)).toMatchObject([
      {
        slug: 'amazon',
        attempts: 1,
        lastError: expect.stringContaining('failed after 4 attempts'),
      },
    ]);

    pageAvailable = true;
    const retry = await retryFreehirePageFailuresTick(
      db,
      client,
      20,
      () => new Date('2026-12-08T00:01:00Z'),
    );
    expect(retry).toMatchObject({ read: 1, failures: { remaining: 0, retryable: 0 } });
    expect(db.prepare('SELECT slug FROM freehire_company_source_candidates').get()).toMatchObject({
      slug: 'amazon',
    });
  });

  it('paginates company job lists and resolves every distinct FreeHire apply URL', async () => {
    const pages = new Map<number, unknown>([
      [
        1,
        companyPagePayload(
          'Acme',
          [
            { source: 'lever', applyUrl: 'https://freehire.me/api/v1/go/a' },
            { source: 'lever', applyUrl: 'https://freehire.me/api/v1/go/b' },
            {
              source: 'lever',
              url: 'https://freehire.me/jobs/placeholder',
              applyUrl: 'https://freehire.me/api/v1/go/e',
            },
            { source: 'workable', applyUrl: 'https://careers.acme.com/openings' },
            {
              source: 'lever',
              url: 'https://careers.acme.com/positions/1',
              applyUrl: 'https://freehire.me/api/v1/go/f',
            },
            { source: 'lever', url: 'https://jobs.lever.co/acme/direct' },
          ],
          45,
        ),
      ],
      [
        2,
        companyPagePayload(
          'Acme',
          [
            { source: 'lever', applyUrl: 'https://freehire.me/api/v1/go/b' },
            { source: 'lever', applyUrl: 'https://freehire.me/api/v1/go/c' },
          ],
          45,
        ),
      ],
      [
        3,
        companyPagePayload(
          'Acme',
          [{ source: 'lever', applyUrl: 'https://freehire.me/api/v1/go/d' }],
          45,
        ),
      ],
    ]);
    const pageRequests: string[] = [];
    const applyRequests: string[] = [];
    const fetchImpl = (async (raw: string) => {
      const request = new URL(raw);
      if (request.pathname.startsWith('/companies/')) {
        pageRequests.push(request.pathname + request.search);
        return new Response(
          JSON.stringify(pages.get(Number(request.searchParams.get('page') ?? '1'))),
          { status: 200 },
        );
      }
      applyRequests.push(request.pathname);
      const slug = request.pathname.split('/').at(-1);
      if (request.pathname === '/api/v1/go/e') {
        return new Response(null, {
          status: 302,
          headers: { location: 'https://freehire.me/api/v1/jobs/e/apply' },
        });
      }
      return new Response(null, {
        status: 302,
        headers: {
          location: `https://jobs.lever.co/acme/${request.pathname.includes('/jobs/e/') ? 'e' : slug}`,
        },
      });
    }) as typeof fetch;
    const oldFlag = process.env.OPENQAREER_FREEHIRE_APPLY_URL_BACKFILL;
    process.env.OPENQAREER_FREEHIRE_APPLY_URL_BACKFILL = '1';
    try {
      const client = new FreehirePagesClient(
        fetchImpl,
        async () => {},
        () => 0,
      );
      const card = await client.card('acme');
      expect(card).toMatchObject({ jobCount: 45, jobPagesFetched: 3, jobsTruncated: false });
      expect(pageRequests).toEqual([
        '/companies/acme/__data.json',
        '/companies/acme/__data.json?page=2',
        '/companies/acme/__data.json?page=3',
      ]);
      expect(applyRequests).toHaveLength(7);
      expect(card?.jobs.filter((job) => job.resolvedUrl)).toHaveLength(8);
      expect(card?.jobs[1]?.resolvedUrl).toBe('https://jobs.lever.co/acme/b');
      expect(card?.jobs[2]?.resolvedUrl).toBe('https://jobs.lever.co/acme/e');
      expect(card?.jobs[3]?.resolvedUrl).toBe('https://careers.acme.com/openings');
      expect(card?.jobs[4]).toMatchObject({
        url: 'https://careers.acme.com/positions/1',
        resolvedUrl: 'https://jobs.lever.co/acme/f',
      });
      expect(card?.jobs[6]?.resolvedUrl).toBe('https://jobs.lever.co/acme/b');
      expect(boardsOfCard(card!)).toEqual([
        { provider: 'lever', slug: 'acme', companyMatched: true },
      ]);
      expect(employerJobSite(card!)).toMatchObject({
        origin: 'https://careers.acme.com/',
        careers: 'https://careers.acme.com/',
      });
    } finally {
      if (oldFlag === undefined) delete process.env.OPENQAREER_FREEHIRE_APPLY_URL_BACKFILL;
      else process.env.OPENQAREER_FREEHIRE_APPLY_URL_BACKFILL = oldFlag;
    }
  });

  it('finishes a supplied worklist without fetching a sitemap', async () => {
    const db = new DatabaseSync(':memory:');
    const now = new Date('2026-12-08T00:00:00Z');
    const worklist = {
      planSha256: 'c'.repeat(64),
      planCount: 1,
      inputSha256: 'd'.repeat(64),
      inputCount: 1,
    };
    initializeFreehirePagesShardState(db, 0, 1, worklist, now);
    const requests: string[] = [];
    const fetchImpl = (async (url: string) => {
      const request = new URL(url);
      requests.push(request.pathname + request.search);
      return new Response('', { status: 404 });
    }) as typeof fetch;
    const client = new FreehirePagesClient(
      fetchImpl,
      async () => {},
      () => 0,
    );
    const pass = {
      slugs: ['gone-company'],
      finishAfterSlugs: true,
      applyUrlBackfill: true,
      batchSize: 10,
      inFlight: 1,
    };
    const fetched = await runPagesTick(db, client, pass, () => now);
    const finished = await runPagesTick(db, client, pass, () => now);
    expect(fetched.state.index).toBe(1);
    expect(finished.state.done).toBe(now.toISOString());
    expect(requests).toEqual(['/companies/gone-company/__data.json']);
  });

  it('runs production reconciliation while company-page fetching is disabled', async () => {
    const db = new DatabaseSync(':memory:');
    db.exec(COMPANY_DIRECTORY_MIGRATION);
    db.exec(PLACEMENT_TABLES);
    const oldOff = process.env.OPENQAREER_FREEHIRE_PAGES_OFF;
    const oldApply = process.env.OPENQAREER_FREEHIRE_APPLY_URL_BACKFILL;
    const oldReconcile = process.env.OPENQAREER_FREEHIRE_CANDIDATE_RECONCILE;
    const events: string[] = [];
    process.env.OPENQAREER_FREEHIRE_PAGES_OFF = '1';
    process.env.OPENQAREER_FREEHIRE_APPLY_URL_BACKFILL = '1';
    process.env.OPENQAREER_FREEHIRE_CANDIDATE_RECONCILE = '1';
    const stop = runFreehirePagesLoop(
      db,
      {
        info: (_details, message) => events.push(message),
        error: (_details, message) => events.push(message),
      },
      0,
    );
    try {
      await new Promise((resolve) => setTimeout(resolve, 25));
      expect(events).toContain('freehire-pages-disabled');
      expect(
        db
          .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='freehire_pages_state'")
          .get(),
      ).toBeUndefined();
      expect(
        db
          .prepare(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='freehire_candidate_reconcile_state'",
          )
          .get(),
      ).toBeTruthy();
    } finally {
      stop();
      if (oldOff === undefined) delete process.env.OPENQAREER_FREEHIRE_PAGES_OFF;
      else process.env.OPENQAREER_FREEHIRE_PAGES_OFF = oldOff;
      if (oldApply === undefined) delete process.env.OPENQAREER_FREEHIRE_APPLY_URL_BACKFILL;
      else process.env.OPENQAREER_FREEHIRE_APPLY_URL_BACKFILL = oldApply;
      if (oldReconcile === undefined) delete process.env.OPENQAREER_FREEHIRE_CANDIDATE_RECONCILE;
      else process.env.OPENQAREER_FREEHIRE_CANDIDATE_RECONCILE = oldReconcile;
    }
  });
});
