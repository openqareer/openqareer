/**
 * B645: polite reader of freehire.me public pages. Requests start at least `gapMs`
 * apart (3/s by default) with up to 3 in flight; a 429 or 5xx doubles the gap and
 * waits, clean answers slowly narrow it back. Same IP always; a long Retry-After is
 * freehire's own limit and stops the pass (FreehirePagesLimitError) instead of retrying.
 */
import {
  FREEHIRE_SITE,
  PAGES_USER_AGENT,
  cardOfPageData,
  slugsOfSitemap,
  type FreehirePageCard,
  withoutFreehireTracking,
} from './freehirePages';
import { isPublicHost } from '../../connectors/publicHost';

// 205 ms caps this client near 293 requests/min, below FreeHire's 300/min guest read limit.
const MIN_GAP_MS = 205;
const START_GAP_MS = 333;
const MAX_GAP_MS = 15_000;
const MAX_ATTEMPTS = 4;
const LONG_RETRY_AFTER_S = 600;
const MAX_FREEHIRE_REDIRECT_HOPS = 5;
const COMPANY_PAGE_SIZE = 20;
// FreeHire company pages expose 20 jobs/page and cap the public page window at 2,000 jobs.
const MAX_COMPANY_JOB_PAGES = 100;
const FREEHIRE_HOST = new URL(FREEHIRE_SITE).hostname;
/** A 10 000-row shard is built on a cache miss: 11.11 four 30 s tries failed on prod. */
const SITEMAP_TIMEOUT_MS = 120_000;

export class FreehirePagesLimitError extends Error {
  constructor(
    readonly untilMs: number,
    readonly status: number,
  ) {
    super(`freehire pages limited (HTTP ${status})`);
    this.name = 'FreehirePagesLimitError';
  }
}

type Sleep = (ms: number) => Promise<void>;
const realSleep: Sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class FreehirePagesClient {
  private gapMs = START_GAP_MS;
  private nextAt = 0;
  private readonly pageErrors = new Map<string, string>();
  throttled = 0;

  constructor(
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly sleep: Sleep = realSleep,
    private readonly now: () => number = Date.now,
  ) {}

  get currentGapMs(): number {
    return this.gapMs;
  }

  pageError(slug: string): string | undefined {
    return this.pageErrors.get(slug);
  }

  /** Reserves the next start slot so parallel callers stay `gapMs` apart. */
  private async slot(): Promise<void> {
    const at = Math.max(this.now(), this.nextAt);
    this.nextAt = at + this.gapMs;
    const wait = at - this.now();
    if (wait > 0) await this.sleep(wait);
  }

  private async get(path: string, accept: string, timeoutMs = 30_000): Promise<string | null> {
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      await this.slot();
      let status = 0;
      let retryAfter = 0;
      try {
        const response = await this.fetchImpl(`${FREEHIRE_SITE}${path}`, {
          headers: { accept, 'user-agent': PAGES_USER_AGENT },
          signal: AbortSignal.timeout(timeoutMs),
        });
        status = response.status;
        if (status === 200) {
          this.gapMs = Math.max(MIN_GAP_MS, Math.round(this.gapMs * 0.98));
          return await response.text();
        }
        if (status === 404 || status === 410) return null;
        retryAfter = Number(response.headers?.get('retry-after')) || 0;
      } catch {
        status = 0;
      }
      if (status !== 0 && status !== 429 && status < 500)
        throw new Error(`freehire HTTP ${status}`);
      if (status === 429 || status >= 500) {
        this.throttled += 1;
        this.gapMs = Math.min(MAX_GAP_MS, this.gapMs * 2);
      }
      if (status === 429 && retryAfter > LONG_RETRY_AFTER_S)
        throw new FreehirePagesLimitError(this.now() + retryAfter * 1000, status);
      const pause = Math.max(retryAfter * 1000, 2 ** attempt * 2_000);
      this.nextAt = Math.max(this.nextAt, this.now() + pause);
      await this.sleep(pause);
    }
    throw new Error(`freehire ${path} failed after ${MAX_ATTEMPTS} attempts`);
  }

  async sitemapSlugs(offset: number): Promise<readonly string[]> {
    const xml = await this.get(
      `/sitemap-companies.xml?offset=${offset}`,
      'application/xml',
      SITEMAP_TIMEOUT_MS,
    );
    return xml ? slugsOfSitemap(xml) : [];
  }

  /** undefined: page failed after retries; null: no company on the page. */
  async card(slug: string): Promise<FreehirePageCard | null | undefined> {
    this.pageErrors.delete(slug);
    try {
      const first = await this.companyPage(slug, 1);
      if (!first) return first;
      if (first.jobListComplete === false) return undefined;
      let jobCount = Math.max(first.jobCount ?? first.jobs.length, first.jobs.length);
      let pagesToFetch = Math.min(
        Math.max(1, Math.ceil(jobCount / COMPANY_PAGE_SIZE)),
        MAX_COMPANY_JOB_PAGES,
      );
      const jobs = [...first.jobs];
      let jobsTruncated = Math.ceil(jobCount / COMPANY_PAGE_SIZE) > MAX_COMPANY_JOB_PAGES;
      let pagesFetched = 1;
      for (let page = 2; page <= pagesToFetch; page += 1) {
        const next = await this.companyPage(slug, page);
        if (next === undefined) return undefined;
        if (next?.jobListComplete === false) return undefined;
        if (!next) {
          jobsTruncated = true;
          break;
        }
        jobs.push(...next.jobs);
        pagesFetched += 1;
        if (next.jobCount !== undefined && next.jobCount > jobCount) {
          jobCount = next.jobCount;
          pagesToFetch = Math.min(
            Math.max(1, Math.ceil(jobCount / COMPANY_PAGE_SIZE)),
            MAX_COMPANY_JOB_PAGES,
          );
          jobsTruncated ||= Math.ceil(jobCount / COMPANY_PAGE_SIZE) > MAX_COMPANY_JOB_PAGES;
        }
      }
      const card = {
        ...first,
        jobs,
        jobCount,
        jobPagesFetched: pagesFetched,
        jobsTruncated,
      };
      return this.resolveApplyLinks(card);
    } catch (error: unknown) {
      if (error instanceof FreehirePagesLimitError) throw error;
      this.pageErrors.set(slug, error instanceof Error ? error.message : 'unknown page error');
      return undefined;
    }
  }

  private async companyPage(
    slug: string,
    pageNumber: number,
  ): Promise<FreehirePageCard | null | undefined> {
    const query = pageNumber > 1 ? `?page=${pageNumber}` : '';
    const body = await this.get(
      `/companies/${encodeURIComponent(slug)}/__data.json${query}`,
      'application/json',
    );
    return body ? cardOfPageData(slug, JSON.parse(body)) : null;
  }

  /** Resolve each distinct apply link once; duplicate job rows share the same destination. */
  private async resolveApplyLinks(card: FreehirePageCard): Promise<FreehirePageCard> {
    if (process.env.OPENQAREER_FREEHIRE_APPLY_URL_BACKFILL !== '1') return card;
    const jobs = [...card.jobs];
    const resolvedByApplyUrl = new Map<string, string | null>();
    for (let i = 0; i < jobs.length; i += 1) {
      const job = jobs[i]!;
      const directUrl = this.publicDirectUrl(job.url);
      if (directUrl && directUrl !== job.url) jobs[i] = { ...job, url: directUrl };
      if (!job.applyUrl || job.resolvedUrl) continue;
      if (resolvedByApplyUrl.has(job.applyUrl)) {
        const cached = resolvedByApplyUrl.get(job.applyUrl);
        if (cached) jobs[i] = { ...job, resolvedUrl: cached };
        continue;
      }
      const resolvedUrl = await this.resolveApplyUrl(job.applyUrl);
      resolvedByApplyUrl.set(job.applyUrl, resolvedUrl);
      if (resolvedUrl) jobs[i] = { ...job, resolvedUrl };
    }
    return { ...card, jobs };
  }

  private publicDirectUrl(raw: string): string | null {
    try {
      const url = new URL(raw);
      if (this.isFreehireHost(url.hostname) || !isPublicHost(url)) return null;
      return withoutFreehireTracking(url.toString());
    } catch {
      return null;
    }
  }

  private isFreehireHost(hostname: string): boolean {
    const host = hostname.toLowerCase();
    return host === FREEHIRE_HOST || host.endsWith(`.${FREEHIRE_HOST}`);
  }

  /** Resolve only FreeHire's own apply redirect; never store the redirect as the employer source URL. */
  private async resolveApplyUrl(raw: string, redirectDepth = 0): Promise<string | null> {
    let applyUrl: URL;
    try {
      applyUrl = new URL(raw);
    } catch {
      return null;
    }
    if (!isPublicHost(applyUrl)) return null;
    if (!this.isFreehireHost(applyUrl.hostname))
      return withoutFreehireTracking(applyUrl.toString());
    if (redirectDepth >= MAX_FREEHIRE_REDIRECT_HOPS) return null;
    const supportedApplyPath =
      /^\/api\/v1\/go\/[^/]+\/?$/i.test(applyUrl.pathname) ||
      /^\/api\/v1\/jobs\/[^/]+\/apply\/?$/i.test(applyUrl.pathname);
    if (applyUrl.protocol !== 'https:' || !supportedApplyPath) return null;

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      await this.slot();
      let status = 0;
      let retryAfter = 0;
      let response: Response | undefined;
      try {
        response = await this.fetchImpl(applyUrl.toString(), {
          headers: { accept: 'text/html,application/json', 'user-agent': PAGES_USER_AGENT },
          redirect: 'manual',
          signal: AbortSignal.timeout(20_000),
        });
        status = response.status;
        if ([301, 302, 303, 307, 308].includes(status)) {
          const location = response.headers.get('location');
          if (!location) return null;
          const destination = new URL(location, applyUrl);
          if (this.isFreehireHost(destination.hostname))
            return this.resolveApplyUrl(destination.toString(), redirectDepth + 1);
          if (destination.protocol !== 'https:' || !isPublicHost(destination)) return null;
          for (const key of [...destination.searchParams.keys()])
            if (/^utm_/i.test(key)) destination.searchParams.delete(key);
          this.gapMs = Math.max(MIN_GAP_MS, Math.round(this.gapMs * 0.98));
          return withoutFreehireTracking(destination.toString());
        }
        if (status === 404 || status === 410) return null;
        retryAfter = Number(response.headers.get('retry-after')) || 0;
      } catch {
        status = 0;
      } finally {
        if (response?.body) await response.body.cancel().catch(() => {});
      }

      if (status !== 0 && status !== 429 && status < 500) return null;
      if (status === 429 || status >= 500) {
        this.throttled += 1;
        this.gapMs = Math.min(MAX_GAP_MS, this.gapMs * 2);
      }
      if (status === 429 && retryAfter > LONG_RETRY_AFTER_S)
        throw new FreehirePagesLimitError(this.now() + retryAfter * 1000, status);
      const pause = Math.max(retryAfter * 1000, 2 ** attempt * 2_000);
      this.nextAt = Math.max(this.nextAt, this.now() + pause);
      await this.sleep(pause);
    }
    return null;
  }
}
