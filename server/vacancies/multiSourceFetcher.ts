import type { ReadingRuleRuntime } from '../companyDirectory/readingRules/ruleRuntime';
import { parseRssJobFeed } from '../connectors/rssFeedParser';
import { readBoundedText } from '../connectors/readBoundedJson';
import { isPublicHost, resolvesPublic } from '../connectors/publicHost';
// SSRF: хосты досок приходят с чужих страниц, поэтому каждый fetch модуля проверяемый.
import { publicFetch as fetch, publicWebFetch } from '../connectors/publicFetch';
import { normalizeJsonSource } from './jsonSourceAdapters';
import { parseAtsBoardSourceId, paceTalentclueRequest } from './atsBoardAdapters';
import { atsBoardFeed, type AtsBoardEntry } from './freehire/atsFamilies';
import { createFeedClient } from './freehire/feedClient';
import { sitemapFeed, type SitemapBoard } from './freehire/sitemapJsonLdFeed';
import { parseTelegramChannelHtml } from '../connectors/telegramChannelParser';
import type { HhVacancySample } from '../connectors/hhVacancySearch';
import type { VacancySample } from '../domain/vacancy';
import type { UnifiedVacancy, VacancySourceConfig } from '../domain/unifiedVacancy';
import type { SourceFetcher } from './multiSourceVacancyEngine';
import type { RobotsFetcher } from './robotsPolicyLoader';
import type { HhCrawlCoordinator } from './hhCrawlCoordinator';
import { pagingPlanFor, type PagedRequest } from './pagedJsonSources';
import type { SourceReading } from './multiSourceVacancyEngine';
import { CROSSOVER_KONTENT_URL, CROSSOVER_SOURCE_ID, fetchCrossover } from './crossoverSource';
import { LINKEDIN_SOURCE_ID, fetchLinkedinGuest } from './linkedinGuestSource';
import {
  BAYT_SOURCE_ID,
  fetchWithStealthFallback,
  isCloudflareChallenge,
  normalizeBaytHtml,
} from './jobspyAdapters';
import { baytHeaders } from './jobspyEndpoints';
import type { LinkedinCrawlerDeps } from '../crawler/linkedinIngestRunner';
import { withRequestTimeout } from './requestTimeout';
import { fetchYcWorkAtStartup, YC_WORK_AT_STARTUP_SOURCE_ID } from './ycWorkAtStartupSource';
import {
  CORPORATE_JSON_ENDPOINTS,
  fetchCorporateJsonApiVacancies,
} from './corporateJsonApiAdapter';
import { NEXT_DATA_CAREER_ENDPOINTS, fetchNextDataVacancies } from './nextDataCareerAdapter';
import { CORPORATE_HTML_ENDPOINTS, fetchCorporateHtmlVacancies } from './corporateHtmlAdapter';
import {
  LINKEDIN_GROUP_B_TARGETS,
  fetchLinkedinCompanyVacancies,
} from './linkedinCompanyGuestAdapter';
import {
  budgetedFetch,
  createLinkedinGuestBudget,
  type LinkedinGuestBudget,
} from './linkedinGuestBudget';
import { fetchGenericCorporateVacancies } from './genericCorporateSiteAdapter';
import type { RenderScriptPage } from './scriptPageRenderer';
import { fetchBamboohrBoard } from './bamboohrBoardFetch';
import { fetchPaycomBoard } from './paycomBoardFetch';
import {
  fetchAvatureBoard,
  fetchGemBoard,
  fetchMokaHRBoard,
  fetchRipplingBoard,
} from './atsBoardSourceFetchers';
import { fetchFreehireFeed, freehireFeedFor } from './freehire/freehireFeeds';

type HhSearch = (input: { text: string; perPage?: number }) => Promise<HhVacancySample>;
type RemotiveSearch = (input: { text: string; perPage?: number }) => Promise<VacancySample>;

/**
 * Доска работодателя отдаёт весь список целиком: у Ashby это до 10 МБ (замер
 * `airwallex`, 2026-09-05), у Greenhouse с текстом вакансий — до 1,7 МБ. Пока
 * потолок был 15 с, волна больших досок упиралась в него и записывала живым
 * площадкам отказ «aborted due to timeout» (прод 2026-09-06, 92 источника).
 */
const JSON_SOURCE_TIMEOUT_MS = 45_000;
// SwissDevJobs' EU-prod feed measured 1,598,437 decoded bytes (2026-12-05).
// Keep RSS responses bounded while leaving room for larger public feeds.
const MAX_RSS_FEED_BYTES = 8 * 1024 * 1024;
const MAX_ROBOTS_BYTES = 256 * 1024;

/**
 * Boards whose key carries a host (UKG Ready, Eightfold, REXX, Oracle, Taleo…)
 * point at a host taken from directory data; it must be public before polling.
 */
async function directoryHostIsPrivate(board: string, targetUrl: string): Promise<boolean> {
  let head: string;
  try {
    head = decodeURIComponent(board).split(/[/:?]/)[0] ?? '';
  } catch {
    return true;
  }
  if (!head.includes('.')) return false;
  try {
    const url = new URL(targetUrl);
    return !isPublicHost(url) || !(await resolvesPublic(url.hostname));
  } catch {
    return true;
  }
}

/** Shared cap for public ATS/site responses read by the PR #1525 readers. */
const MAX_ATS_RESPONSE_BYTES = 8 * 1024 * 1024;

/** One byte-capped body reader for every new ATS reader; never buffers past the cap. */
async function readAtsBody(response: Response): Promise<string> {
  if (response.body && typeof response.body.getReader === 'function') {
    return readBoundedText(response, MAX_ATS_RESPONSE_BYTES);
  }
  const text = await response.text();
  if (text.length > MAX_ATS_RESPONSE_BYTES) throw new Error('vacancy_source_response_too_large');
  return text;
}
const MAX_PUBLIC_REDIRECTS = 3;
/**
 * B622: большие ответы Greenhouse и SmartRecruiters могут занимать весь слот
 * опроса, пока maintenance обслуживает другие источники. На загруженном цикле
 * событий прежних 45 с не хватало и страница терялась как timeout.
 */
const LARGE_BOARD_TIMEOUT_MS = 120_000;

export function jsonSourceTimeoutMs(url: string): number {
  const isLargeBoard =
    /^https:\/\/boards-api\.greenhouse\.io\//i.test(url) ||
    /^https:\/\/api\.smartrecruiters\.com\/v1\/companies\/[^/]+\/postings(?:\?|$)/i.test(url);
  return isLargeBoard ? LARGE_BOARD_TIMEOUT_MS : JSON_SOURCE_TIMEOUT_MS;
}
const LINKEDIN_PAGE_TIMEOUT_MS = 20_000;

const FETCH_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (compatible; openqareer/1.0; +https://openqareer.com)',
} as const;

/**
 * Fetch a public source URL without allowing fetch() to follow redirects before
 * the destination host has been checked. RSS and robots URLs can originate in
 * source records, so every hop must stay on a public host.
 */
async function fetchPublicResource(url: string, init: RequestInit): Promise<Response> {
  let current: URL;
  try {
    current = new URL(url);
  } catch {
    throw new Error('vacancy_source_url_invalid');
  }
  const redirectStatuses = new Set([301, 302, 303, 307, 308]);
  for (let redirects = 0; ; redirects += 1) {
    if (!isPublicHost(current) || !(await resolvesPublic(current.hostname)))
      throw new Error('vacancy_source_host_not_public');
    // RSS и robots бывают на http: проверки те же, кроме требования https.
    const send = current.protocol === 'https:' ? fetch : publicWebFetch;
    const response = await send(current, { ...init, redirect: 'manual' });
    if (!redirectStatuses.has(response.status)) return response;

    const location = response.headers.get('location');
    if (!location || redirects >= MAX_PUBLIC_REDIRECTS) {
      await response.body?.cancel();
      throw new Error('vacancy_source_redirect_rejected');
    }
    let next: URL;
    try {
      next = new URL(location, current);
    } catch {
      await response.body?.cancel();
      throw new Error('vacancy_source_redirect_rejected');
    }
    await response.body?.cancel();
    if (current.protocol === 'https:' && next.protocol !== 'https:')
      throw new Error('vacancy_source_redirect_rejected');
    current = next;
  }
}

function hhSampleToUnified(sample: HhVacancySample, sourceId: string): UnifiedVacancy[] {
  return sample.items.map((v) => ({
    id: v.id,
    fingerprint: v.id,
    title: v.title,
    company: v.company,
    location: v.location,
    salary: v.salary
      ? {
          from: v.salary.from ?? undefined,
          to: v.salary.to ?? undefined,
          currency: v.salary.currency,
        }
      : undefined,
    description: v.title,
    requiredSkills: v.requirements ?? [],
    url: v.sourceUrl,
    provenance: {
      sourceType: 'hh' as const,
      sourceId,
      sourceUrl: v.sourceUrl,
      observedAt: new Date().toISOString(),
    },
    publishedAt: v.publishedAt ?? new Date().toISOString(),
    status: 'active' as const,
  }));
}

function remotiveSampleToUnified(sample: VacancySample, sourceId: string): UnifiedVacancy[] {
  return sample.items.map((v) => ({
    id: v.id,
    fingerprint: v.id,
    title: v.title,
    company: v.company,
    location: v.location,
    isRemote: true,
    description: v.title,
    requiredSkills: v.requirements ?? [],
    url: v.sourceUrl,
    provenance: {
      sourceType: 'remotive' as const,
      sourceId,
      sourceUrl: v.sourceUrl,
      observedAt: new Date().toISOString(),
    },
    publishedAt: v.publishedAt ?? new Date().toISOString(),
    status: 'active' as const,
  }));
}

/** B646: 500 ms spacing between requests to https://t.me/s/ to avoid throttling / ETIMEDOUT. */
export const TELEGRAM_REQUEST_DELAY_MS = 500;
export const TELEGRAM_SOURCE_TIMEOUT_MS = 15_000;

let telegramPacingQueue: Promise<void> = Promise.resolve();

export function paceTelegramRequest(
  sleep: (ms: number) => Promise<void> = defaultSleep,
  paceMs: number = TELEGRAM_REQUEST_DELAY_MS,
): Promise<void> {
  const prior = telegramPacingQueue;
  let release: () => void;
  telegramPacingQueue = new Promise<void>((resolve) => {
    release = resolve;
  });
  return prior.then(() => sleep(paceMs).then(release));
}

async function fetchTelegramChannel(
  source: VacancySourceConfig,
  sleep: (ms: number) => Promise<void> = defaultSleep,
): Promise<UnifiedVacancy[]> {
  const channelMatch = source.targetUrl.match(/t\.me\/(?:s\/)?([a-zA-Z0-9_]+)/i);
  const channelName = channelMatch ? channelMatch[1] : source.id.replace(/^src-tg-/, '');
  try {
    await paceTelegramRequest(sleep);
    const html = await withRequestTimeout(TELEGRAM_SOURCE_TIMEOUT_MS, async (signal) => {
      const res = await fetch(`https://t.me/s/${channelName}`, {
        headers: { ...FETCH_HEADERS, Accept: 'text/html,application/xhtml+xml' },
        signal,
      });
      if (!res.ok) throw new Error(`vacancy_source_unreachable: ${res.status}`);
      return res.text();
    });
    const vacancies = parseTelegramChannelHtml(html, {
      channelName,
      sourceId: source.id,
      observedAt: new Date().toISOString(),
    });
    return vacancies;
  } catch (reason) {
    // An unreachable channel is not an empty channel. Returning [] here made
    // syncSource take its success path and paint the source «Активен» (B161).
    throw reason instanceof Error ? reason : new Error('vacancy_source_unreachable');
  }
}

/**
 * A board's own JSON endpoint. The observation time is taken before the record
 * objects are built, so `observedAt` names the moment of the request (B164).
 */
function objectRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function gupyText(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
}

async function fetchGupyBoard(
  source: VacancySourceConfig,
  board: string,
  getKnownVacancy?: (id: string) => UnifiedVacancy | undefined,
): Promise<UnifiedVacancy[] | SourceReading> {
  const listUrl = `https://private-api.gupy.io/job-publication/public/jobs?subdomain=${encodeURIComponent(board)}`;
  const listing = await fetchJsonPayload({ url: listUrl });
  const rows = Array.isArray(objectRecord(listing.payload).data)
    ? objectRecord(listing.payload).data as unknown[]
    : [];
  const enriched: unknown[] = new Array(rows.length);
  let cursor = 0;
  let detailFailed = false;

  const detailWorker = async () => {
    while (cursor < rows.length) {
      const index = cursor++;
      const posting = objectRecord(rows[index]);
      const id = gupyText(posting.id);
      const title = gupyText(posting.name);
      const jobUrl = `https://${board}.gupy.io/jobs/${encodeURIComponent(id)}`;
      const known = id ? getKnownVacancy?.(`${source.id}:${id}`) : undefined;
      const knownDescription =
        known?.fullDescription ||
        (known?.description && known.description !== known.title ? known.description : '');
      if (known && knownDescription) {
        enriched[index] = {
          ...posting,
          jobUrl,
          description: known.description,
          fullDescription: known.fullDescription ?? known.description,
          requiredSkills: known.requiredSkills,
          publishedAt: known.publishedAt,
        };
        continue;
      }

      if (!id) {
        detailFailed = true;
        enriched[index] = { ...posting, jobUrl, description: title };
        continue;
      }
      try {
        const detailUrl = `https://private-api.gupy.io/job-publication/public/jobs/${encodeURIComponent(id)}`;
        const result = await fetchJsonPayload({ url: detailUrl });
        const detail = objectRecord(result.payload);
        const description = [
          gupyText(detail.description),
          gupyText(detail.responsibilities),
          gupyText(detail.prerequisites),
          gupyText(detail.relevantExperiences),
        ].filter(Boolean).join('\n\n');
        enriched[index] = {
          ...posting,
          jobUrl,
          description: description || title,
          fullDescription: description || undefined,
          publishedAt: gupyText(detail.publishedAt) || undefined,
        };
      } catch {
        detailFailed = true;
        enriched[index] = {
          ...posting,
          jobUrl,
          description: known?.description || title,
          fullDescription: known?.fullDescription,
          requiredSkills: known?.requiredSkills,
          publishedAt: known?.publishedAt,
        };
      }
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(2, rows.length) }, () => detailWorker()),
  );
  const vacancies = normalizeJsonSource(source.id, enriched, {
    observedAt: listing.observedAt,
    sourceName: source.name,
    sourceUrl: listUrl,
  });
  return detailFailed ? { vacancies, partial: true } : vacancies;
}

async function fetchSolidesBoard(
  source: VacancySourceConfig,
  board: string,
): Promise<UnifiedVacancy[] | SourceReading> {
  const pageSize = 25;
  const maxPages = 1_000;
  const postings: unknown[] = [];
  let page = 1;
  let totalPages = 1;
  let observedAt = new Date().toISOString();
  let partial = false;
  while (page <= Math.min(totalPages, maxPages)) {
    const url = `https://apigw.solides.com.br/jobs/v3/home/vacancy?slug=${encodeURIComponent(board)}&take=${pageSize}&page=${page}`;
    try {
      const result = await fetchJsonPayload({ url });
      observedAt = result.observedAt;
      const envelope = objectRecord(result.payload);
      const data = objectRecord(envelope.data);
      const rows = Array.isArray(data.data)
        ? data.data as unknown[]
        : [];
      totalPages = Number(data.totalPages) || 1;
      postings.push(...rows);
      if (page >= totalPages) break;
      page += 1;
    } catch (error: unknown) {
      if (page === 1) throw error;
      partial = true;
      break;
    }
  }
  if (page > maxPages && page <= totalPages) partial = true;
  const vacancies = normalizeJsonSource(source.id, postings, {
    observedAt,
    sourceName: source.name,
    sourceUrl: source.targetUrl,
  });
  return partial ? { vacancies, partial: true } : vacancies;
}

async function fetchManatalBoard(
  source: VacancySourceConfig,
  board: string,
): Promise<UnifiedVacancy[] | SourceReading> {
  const baseUrl = `https://open.api.manatal.com/open/v3/career-page/${encodeURIComponent(board)}/jobs/`;
  let nextUrl = baseUrl;
  let observedAt = new Date().toISOString();
  let partial = false;
  const postings: unknown[] = [];
  for (let page = 0; page < 200 && nextUrl; page += 1) {
    const current = new URL(nextUrl, baseUrl);
    if (current.protocol !== 'https:' || current.hostname !== 'open.api.manatal.com') {
      throw new Error('manatal: pagination next link left the public API host');
    }
    try {
      const result = await fetchJsonPayload({ url: current.toString() });
      observedAt = result.observedAt;
      const response = objectRecord(result.payload);
      const rows = Array.isArray(response.results) ? response.results as unknown[] : [];
      postings.push(...rows);
      nextUrl = typeof response.next === 'string' ? response.next : '';
      if (rows.length === 0) break;
    } catch (error: unknown) {
      if (page === 0) throw error;
      partial = true;
      break;
    }
  }
  if (nextUrl) partial = true;
  const vacancies = normalizeJsonSource(source.id, postings, {
    observedAt,
    sourceName: source.name,
    sourceUrl: baseUrl,
  });
  return partial ? { vacancies, partial: true } : vacancies;
}

interface AtsHtmlBoardLink {
  id: string;
  url: string;
  title?: string;
}

function htmlBoardPostingId(provider: string, pathname: string): string | undefined {
  if (provider === 'herp') {
    const id = /^\/v1\/[^/]+\/([^/]+)\/?$/i.exec(pathname)?.[1];
    return id && !/^(?:top|apply)$/i.test(id) ? id : undefined;
  }
  if (provider === 'talentsoft') return /_(\d+)\.aspx$/i.exec(pathname)?.[1];
  if (provider === 'bizneo') return /^\/jobs\/([A-Za-z0-9][A-Za-z0-9_.~%-]*)\/?$/i.exec(pathname)?.[1];
  if (provider === 'pageup') return /^\/(?:[0-9]+\/cw\/en|nmh\/en-us)\/job\/([0-9]+)(?:\/|$)/i.exec(pathname)?.[1];
  if (provider === 'freshteam') return /^\/jobs\/([A-Za-z0-9_-]{12})(?:\/|$)/i.exec(pathname)?.[1];
  if (provider === 'gohire') return /^\/[^/]+\/[^/]*-(\d+)\/?$/i.exec(pathname)?.[1];
  if (provider === 'hrmos') return /^\/pages\/[^/]+\/jobs\/([^/]+)\/?$/i.exec(pathname)?.[1];
  if (provider === 'softgarden') return /^\/job\/(\d+)(?:\/|$)/i.exec(pathname)?.[1];
  if (provider === 'hiringthing') return /^\/job\/(\d+)(?:\/|$)/i.exec(pathname)?.[1];
  if (provider === 'careerplug') return /^\/jobs\/(\d+)(?:\/|$)/i.exec(pathname)?.[1];
  if (provider === 'jazzhr') return /^\/apply\/([A-Za-z0-9]+)(?:\/|$)/i.exec(pathname)?.[1];
  if (provider === 'betterteam') return /^\/[^/]*-([0-9]+)\/?$/i.exec(pathname)?.[1];
  if (provider === 'catsone') return /^\/careers\/\d+\/jobs\/(\d+)(?:\/|$)/i.exec(pathname)?.[1];
  if (provider === 'onlyfy') return /^\/job\/([a-z0-9]+)$/i.exec(pathname)?.[1];
  if (provider === 'careerspage') return /^\/jobs\/([0-9a-fA-F-]{36})(?:\/?$)/i.exec(pathname)?.[1];
  if (provider === 'viterbit') return /^\/[a-z0-9-]+-([a-z0-9]{12})\/?$/i.exec(pathname)?.[1];
  if (provider === 'enlizt') return /^\/vagas\/([^/]+)\/?$/i.exec(pathname)?.[1];
  if (provider === 'odoo') return /^\/(?:[a-z]{2}\/)?jobs\/(?:detail\/)?[^/]*-(\d+)\/?$/i.exec(pathname)?.[1];
  if (provider === 'luxoft') return /^\/jobs\/[^/?#]*-(\d+)(?:[/?#]|$)/i.exec(pathname)?.[1];
  return undefined;
}

function helixjobsPostingId(url: URL, board: string): string | undefined {
  if (url.pathname !== '/_/jobad') return undefined;
  const match = /^([1-9][0-9]*)[Pp]([0-9]+)$/.exec(url.searchParams.get('prj') ?? '');
  if (!match || match[1] !== board) return undefined;
  return match[1] + 'P' + match[2];
}

function htmlBoardLinks(html: string, base: URL, provider: string): AtsHtmlBoardLink[] {
  const links = new Map<string, AtsHtmlBoardLink>();
  for (const match of html.matchAll(/href\s*=\s*["']([^"']+)["']/gi)) {
    const href = (match[1] ?? '').replace(/&amp;/g, '&');
    try {
      const url = new URL(href, base);
      if (url.protocol !== 'https:' || url.hostname.toLowerCase() !== base.hostname.toLowerCase()) continue;
      if (provider === 'herp') url.searchParams.delete('viaCareers');
      const id = provider === 'helixjobs'
        ? helixjobsPostingId(url, base.searchParams.get('iid') ?? '')
        : htmlBoardPostingId(provider, url.pathname);
      if (id && !links.has(id)) links.set(id, { id, url: url.toString() });
    } catch {
      continue;
    }
  }
  return [...links.values()];
}

function herpGroupLinks(html: string, base: URL, board: string): string[] {
  const links = new Map<string, string>();
  const prefix = '/v1/' + board + '/requisition-groups/';
  for (const match of html.matchAll(/href\s*=\s*["']([^"']+)["']/gi)) {
    const href = (match[1] ?? '').replace(/&amp;/g, '&');
    try {
      const url = new URL(href, base);
      if (url.protocol !== 'https:' || url.hostname.toLowerCase() !== 'herp.careers') continue;
      url.searchParams.delete('viaCareers');
      if (!url.pathname.startsWith(prefix)) continue;
      const groupId = url.pathname.slice(prefix.length);
      if (!groupId || groupId.includes('/')) continue;
      links.set(groupId, url.toString());
    } catch {
      continue;
    }
  }
  return [...links.values()];
}

async function fetchHerpHtmlPage(
  rawUrl: string,
  board: string,
): Promise<string> {
  const url = new URL(rawUrl);
  const allowedPrefix = '/v1/' + board;
  if (
    url.protocol !== 'https:' ||
    url.hostname.toLowerCase() !== 'herp.careers' ||
    !url.pathname.startsWith(allowedPrefix) ||
    url.pathname === '/apply' ||
    url.pathname.startsWith('/ref/') ||
    url.searchParams.has('viaCareers')
  ) {
    throw new Error('herp: refusing a URL outside the public board paths');
  }
  return withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) => {
    const response = await fetch(url.toString(), {
      headers: { ...FETCH_HEADERS, Accept: 'text/html,application/xhtml+xml' },
      redirect: 'manual',
      signal,
    });
    if (!response.ok) throw unreachableError(response);
    if (new URL(response.url || url.toString()).hostname.toLowerCase() !== 'herp.careers') {
      throw new Error('herp: board page changed host');
    }
    return response.text();
  });
}

async function fetchHerpBoard(
  source: VacancySourceConfig,
  board: string,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(board)) throw new Error('herp: invalid board slug');
  const base = new URL(source.targetUrl);
  if (
    base.protocol !== 'https:' ||
    base.hostname.toLowerCase() !== 'herp.careers' ||
    base.pathname !== '/v1/' + board
  ) {
    throw new Error('herp: unexpected public board URL');
  }

  const root = await fetchHerpHtmlPage(base.toString(), board);
  const links = new Map<string, AtsHtmlBoardLink>();
  for (const link of htmlBoardLinks(root, base, 'herp')) links.set(link.id, link);
  const groups = herpGroupLinks(root, base, board);
  let partial = false;
  for (const groupUrl of groups) {
    try {
      const html = await fetchHerpHtmlPage(groupUrl, board);
      for (const link of htmlBoardLinks(html, base, 'herp')) {
        if (!links.has(link.id)) links.set(link.id, link);
      }
    } catch {
      partial = true;
    }
  }

  const items = [...links.values()];
  const records: unknown[] = new Array(items.length);
  let cursor = 0;
  let detailFailed = false;
  const detailWorker = async () => {
    while (cursor < items.length) {
      const index = cursor++;
      const link = items[index]!;
      try {
        const html = await fetchHerpHtmlPage(link.url, board);
        const posting = readJsonLdPostings(html)[0];
        if (!posting?.title) {
          detailFailed = true;
          continue;
        }
        records[index] = {
          externalId: link.id,
          identifier: link.id,
          title: posting.title,
          company: posting.company || source.name,
          description: posting.description,
          location: posting.location,
          remote: posting.remote,
          url: link.url,
          datePosted: posting.datePosted,
        };
      } catch {
        detailFailed = true;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(2, items.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, records.filter(Boolean), {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: source.targetUrl,
  });
  return partial || detailFailed ? { vacancies, partial: true } : vacancies;
}

function helixjobsTotal(html: string): number | undefined {
  if (/Keine Ergebnisse gefunden/i.test(html)) return 0;
  const match = /([0-9][0-9.]*)\s*Treffer/i.exec(html);
  if (!match?.[1]) return undefined;
  const total = Number(match[1].replace(/\./g, ''));
  return Number.isFinite(total) ? total : undefined;
}

async function fetchHelixjobsPage(
  rawUrl: string,
  _deps: MultiSourceFetcherDeps,
): Promise<string | null> {
  const url = new URL(rawUrl);
  if (
    url.protocol !== 'https:' ||
    url.hostname.toLowerCase() !== 'helixjobs.com' ||
    !['/_/joblist', '/_/jobad'].includes(url.pathname)
  ) {
    throw new Error('helixjobs: refusing a URL outside the public job portal');
  }
  return withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) => {
    const response = await fetch(url.toString(), {
      headers: { ...FETCH_HEADERS, Accept: 'text/html,application/xhtml+xml' },
      redirect: 'manual',
      signal,
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (location) {
        try {
          if (new URL(location, url).hostname.toLowerCase() !== 'helixjobs.com') return null;
        } catch {
          return null;
        }
      }
      throw unreachableError(response);
    }
    if (!response.ok) throw unreachableError(response);
    return response.text();
  });
}

async function fetchHelixjobsBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[1-9][0-9]*$/.test(board)) throw new Error('helixjobs: board must be an instance id');
  const base = new URL(source.targetUrl);
  if (
    base.protocol !== 'https:' ||
    base.hostname.toLowerCase() !== 'helixjobs.com' ||
    base.pathname !== '/_/joblist' ||
    base.searchParams.get('iid') !== board
  ) {
    throw new Error('helixjobs: unexpected public listing URL');
  }

  const links = new Map<string, AtsHtmlBoardLink>();
  let total = -1;
  let partial = false;
  const maxPages = 400;
  for (let page = 1; page <= maxPages; page += 1) {
    const pageUrl = new URL(base);
    pageUrl.searchParams.set('page', String(page));
    const html = await fetchHelixjobsPage(pageUrl.toString(), deps);
    if (html === null) throw new Error('helixjobs: listing redirected outside the portal');
    if (page === 1) {
      const stated = helixjobsTotal(html);
      if (stated === undefined) throw new Error('helixjobs: first page omitted its posting count');
      total = stated;
      if (total === 0) return [];
    }
    const before = links.size;
    for (const link of htmlBoardLinks(html, pageUrl, 'helixjobs')) {
      if (!links.has(link.id)) links.set(link.id, link);
    }
    if (links.size >= total) break;
    if (links.size === before) {
      partial = true;
      break;
    }
    if (page === maxPages) partial = true;
  }
  if (links.size !== total) partial = true;

  const knownRecords = new Map<string, Record<string, unknown>>();
  const unknown: AtsHtmlBoardLink[] = [];
  for (const link of links.values()) {
    const known = deps.getKnownVacancy?.(source.id + ':' + link.id);
    const description =
      known?.fullDescription ||
      (known?.description && known.description !== known.title ? known.description : '');
    if (known && description) {
      knownRecords.set(link.id, {
        externalId: link.id,
        title: known.title,
        company: known.company || source.name,
        location: known.location,
        remote: known.isRemote ?? false,
        description,
        url: known.url || link.url,
        datePosted: known.publishedAt,
      });
    } else {
      unknown.push(link);
    }
  }

  for (let index = unknown.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    [unknown[index], unknown[swap]] = [unknown[swap]!, unknown[index]!];
  }
  const maxNewDetails = 150;
  const selected = unknown.slice(0, maxNewDetails);
  if (selected.length < unknown.length) partial = true;

  let detailFailed = false;
  let cursor = 0;
  const detailWorker = async () => {
    while (cursor < selected.length) {
      const index = cursor++;
      const link = selected[index]!;
      try {
        const html = await fetchHelixjobsPage(link.url, deps);
        if (html === null) continue;
        const posting = readJsonLdPostings(html)[0];
        if (!posting?.title || !posting.description) {
          detailFailed = true;
          continue;
        }
        knownRecords.set(link.id, {
          externalId: link.id,
          title: posting.title,
          company: posting.company || source.name,
          location: posting.location,
          remote: posting.remote,
          description: posting.description,
          url: link.url,
          datePosted: posting.datePosted,
        });
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : String(error);
        if (!/\b(?:404|410)\b/.test(message)) detailFailed = true;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(2, selected.length) }, () => detailWorker()));

  const vacancies = normalizeJsonSource(source.id, [...knownRecords.values()], {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: source.targetUrl,
  });
  return partial || detailFailed ? { vacancies, partial: true } : vacancies;
}

function rexxPostingId(url: URL): string | undefined {
  return /-[a-z]{2,3}-j(\d+)\.html$/i.exec(url.pathname)?.[1];
}

function rexxPublicHost(host: string): boolean {
  const value = host.toLowerCase();
  return /^[a-z0-9.-]+$/.test(value) &&
    value.includes('.') &&
    value !== 'localhost' &&
    !value.endsWith('.local') &&
    !value.endsWith('.internal') &&
    !/^([0-9]{1,3}\.){3}[0-9]{1,3}$/.test(value);
}

function rexxJobLinks(html: string, base: URL): AtsHtmlBoardLink[] {
  const links = new Map<string, AtsHtmlBoardLink>();
  for (const match of html.matchAll(/href\s*=\s*["']([^"']+)["']/gi)) {
    const href = (match[1] ?? '').replace(/&amp;/g, '&');
    try {
      const url = new URL(href, base);
      if (url.protocol !== 'https:' || !rexxPublicHost(url.hostname)) continue;
      const id = rexxPostingId(url);
      if (!id || links.has(id)) continue;
      url.search = '';
      url.hash = '';
      links.set(id, { id, url: url.toString() });
    } catch {
      continue;
    }
  }
  return [...links.values()];
}

async function fetchRexxHtmlPage(
  rawUrl: string,
  _deps: MultiSourceFetcherDeps,
): Promise<string> {
  const url = new URL(rawUrl);
  if (url.protocol !== 'https:' || !rexxPublicHost(url.hostname)) {
    throw new Error('rexx: refusing a non-public posting URL');
  }
  return withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) => {
    const response = await fetch(url.toString(), {
      headers: { ...FETCH_HEADERS, Accept: 'text/html,application/xhtml+xml' },
      redirect: 'manual',
      signal,
    });
    if (response.status >= 300 && response.status < 400) {
      throw new Error('rexx: redirect not followed');
    }
    if (!response.ok) throw unreachableError(response);
    return response.text();
  });
}

async function fetchRexxBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+(?:\/[A-Za-z0-9._-]+)*$/i.test(board)) {
    throw new Error('rexx: board must be a host with an optional portal path');
  }
  const boardBase = new URL('https://' + board + '/');
  const boardPrefix = boardBase.pathname.replace(/\/$/, '');
  const listPath = boardPrefix + '/stellenangebote.html';
  const baseUrl = 'https://' + boardBase.host + listPath;
  const target = new URL(source.targetUrl);
  if (
    target.protocol !== 'https:' ||
    target.hostname.toLowerCase() !== boardBase.hostname.toLowerCase() ||
    target.pathname !== listPath ||
    target.searchParams.get('all') !== '1' ||
    target.searchParams.get('mode') !== 'list'
  ) {
    throw new Error('rexx: unexpected public listing URL');
  }

  const links = new Map<string, AtsHtmlBoardLink>();
  let partial = false;
  const maxPages = 100;
  const pageSize = 100;
  for (let page = 1; page <= maxPages; page += 1) {
    const pageUrl = new URL(baseUrl);
    pageUrl.searchParams.set('all', '1');
    pageUrl.searchParams.set('mode', 'list');
    pageUrl.searchParams.set('start', String((page - 1) * pageSize));
    let html: string;
    try {
      html = await fetchRexxHtmlPage(pageUrl.toString(), deps);
    } catch {
      if (page === 1) throw new Error('rexx: first listing page could not be read');
      partial = true;
      break;
    }
    if (!/rexx-systems\.com/i.test(html)) {
      if (page === 1) throw new Error('rexx: page is not a REXX portal listing');
      partial = true;
      break;
    }
    const pageLinks = rexxJobLinks(html, pageUrl);
    if (pageLinks.length === 0) break;
    const before = links.size;
    for (const link of pageLinks) {
      if (!links.has(link.id)) links.set(link.id, link);
    }
    if (links.size === before) {
      partial = true;
      break;
    }
    if (page === maxPages) partial = true;
  }

  const knownRecords = new Map<string, Record<string, unknown>>();
  const unknown: AtsHtmlBoardLink[] = [];
  for (const link of links.values()) {
    const known = deps.getKnownVacancy?.(source.id + ':' + link.id);
    const description =
      known?.fullDescription ||
      (known?.description && known.description !== known.title ? known.description : '');
    if (known && description) {
      knownRecords.set(link.id, {
        externalId: link.id,
        title: known.title,
        company: source.name,
        location: known.location,
        remote: known.isRemote ?? false,
        description,
        url: known.url || link.url,
        datePosted: known.publishedAt,
      });
    } else {
      unknown.push(link);
    }
  }
  for (let index = unknown.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    [unknown[index], unknown[swap]] = [unknown[swap]!, unknown[index]!];
  }
  const maxNewDetails = 150;
  const selected = unknown.slice(0, maxNewDetails);
  if (selected.length < unknown.length) partial = true;

  let detailFailed = false;
  let cursor = 0;
  const detailWorker = async () => {
    while (cursor < selected.length) {
      const index = cursor++;
      const link = selected[index]!;
      try {
        const html = await fetchRexxHtmlPage(link.url, deps);
        const posting = readJsonLdPostings(html)[0];
        if (!posting?.title || !posting.description) {
          detailFailed = true;
          continue;
        }
        knownRecords.set(link.id, {
          externalId: link.id,
          title: posting.title,
          company: source.name,
          location: posting.location,
          remote: posting.remote,
          description: posting.description,
          url: link.url,
          datePosted: posting.datePosted,
        });
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : String(error);
        if (!/\b(?:404|410)\b/.test(message)) detailFailed = true;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(2, selected.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, [...knownRecords.values()], {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: baseUrl,
  });
  return partial || detailFailed ? { vacancies, partial: true } : vacancies;
}

function createApplicantStackPacer(deps: MultiSourceFetcherDeps): () => Promise<void> {
  let nextAt = 0;
  let queue = Promise.resolve();
  return async () => {
    const now = deps.now ?? Date.now;
    const sleep = deps.sleep ?? defaultSleep;
    const queued = queue.then(async () => {
      const delay = Math.max(0, nextAt - now());
      if (delay > 0) await sleep(delay);
      nextAt = now() + 5_000;
    });
    queue = queued.then(() => undefined, () => undefined);
    await queued;
  };
}

async function fetchApplicantStackPage(
  rawUrl: string,
  board: string,
  pace: () => Promise<void>,
): Promise<string | null> {
  const host = board.toLowerCase() + '.applicantstack.com';
  const url = new URL(rawUrl);
  if (
    url.protocol !== 'https:' ||
    url.hostname.toLowerCase() !== host ||
    !(url.pathname === '/x/openings' || /^\/x\/detail\/[A-Za-z0-9_-]+\/?$/.test(url.pathname))
  ) {
    throw new Error('applicantstack: refusing a URL outside the public openings/detail paths');
  }
  await pace();
  return withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) => {
    const response = await fetch(url.toString(), {
      headers: { ...FETCH_HEADERS, Accept: 'text/html,application/xhtml+xml' },
      redirect: 'manual',
      signal,
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (location) {
        try {
          if (new URL(location, url).hostname.toLowerCase() !== host) return null;
        } catch {
          return null;
        }
      }
      throw unreachableError(response);
    }
    if (!response.ok) throw unreachableError(response);
    return response.text();
  });
}

function applicantStackListingPage(
  html: string,
  base: URL,
): { rows: Array<{ id: string; title: string; url: string }>; total: number | undefined } | undefined {
  const table = /<table\b[^>]*\bid=["']data-table["'][^>]*>/i.exec(html);
  if (!table) return undefined;
  const tableHtml = /<table\b[^>]*\bid=["']data-table["'][^>]*>([\s\S]*?)<\/table\s*>/i.exec(html)?.[1] ?? '';
  const rows: Array<{ id: string; title: string; url: string }> = [];
  for (const match of tableHtml.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a\s*>/gi)) {
    const href = (match[1] ?? '').replace(/&amp;/g, '&');
    try {
      const url = new URL(href, base);
      if (url.protocol !== 'https:' || url.hostname.toLowerCase() !== base.hostname.toLowerCase()) continue;
      const id = /^\/x\/detail\/([^/?#]+)\/?$/i.exec(url.pathname)?.[1];
      if (!id || rows.some((row) => row.id === id)) continue;
      const title = (match[2] ?? '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/\s+/g, ' ').trim();
      url.search = '';
      url.hash = '';
      rows.push({ id, title, url: url.toString() });
    } catch {
      continue;
    }
  }

  const countMatch = /Showing\s+[0-9,]+\s*-\s*[0-9,]+\s+of\s+([0-9,]+)/i.exec(html);
  const total = countMatch?.[1] ? Number(countMatch[1].replace(/,/g, '')) : rows.length === 0 ? 0 : undefined;
  return { rows, total: Number.isFinite(total) ? total : undefined };
}

async function fetchApplicantStackBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9-]+$/i.test(board)) throw new Error('applicantstack: invalid tenant slug');
  const host = board.toLowerCase() + '.applicantstack.com';
  const pace = createApplicantStackPacer(deps);
  const base = new URL('https://' + host + '/x/openings');
  const target = new URL(source.targetUrl);
  if (
    target.protocol !== 'https:' ||
    target.hostname.toLowerCase() !== host ||
    target.pathname !== '/x/openings'
  ) {
    throw new Error('applicantstack: unexpected public listing URL');
  }

  const postings = new Map<string, { id: string; title: string; url: string }>();
  let total = -1;
  let observedAt = new Date().toISOString();
  let partial = false;
  const maxPages = 50;
  for (let page = 1; page <= maxPages; page += 1) {
    const url = new URL(base);
    if (page > 1) url.searchParams.set('pge', String(page));
    let html: string | null;
    try {
      html = await fetchApplicantStackPage(url.toString(), board, pace);
    } catch (error: unknown) {
      if (page === 1) throw error;
      partial = true;
      break;
    }
    if (html === null) {
      if (page === 1) throw new Error('applicantstack: listing redirected outside the tenant');
      partial = true;
      break;
    }
    const result = applicantStackListingPage(html, base);
    if (!result) {
      if (page === 1) throw new Error('applicantstack: openings table missing');
      partial = true;
      break;
    }
    if (result.total === undefined) throw new Error('applicantstack: listing rows have no stated total');
    if (page === 1) {
      total = result.total;
      if (total === 0) return [];
    } else if (result.total !== total) {
      partial = true;
      break;
    }
    const before = postings.size;
    for (const row of result.rows) {
      if (row.title) postings.set(row.id, row);
      else partial = true;
    }
    if (postings.size >= total) break;
    if (postings.size === before) {
      partial = true;
      break;
    }
    if (page === maxPages) partial = true;
    observedAt = new Date().toISOString();
  }
  if (total < 0) throw new Error('applicantstack: listing did not state a total');
  if (postings.size !== total) partial = true;

  const records = new Map<string, Record<string, unknown>>();
  const unknown: Array<{ id: string; title: string; url: string }> = [];
  for (const posting of postings.values()) {
    const known = deps.getKnownVacancy?.(source.id + ':' + posting.id);
    const description =
      known?.fullDescription ||
      (known?.description && known.description !== known.title ? known.description : '');
    if (known && description) {
      records.set(posting.id, {
        externalId: posting.id,
        title: known.title || posting.title,
        company: known.company || source.name,
        location: known.location,
        remote: known.isRemote ?? false,
        description,
        url: known.url || posting.url,
        datePosted: known.publishedAt,
      });
    } else {
      unknown.push(posting);
    }
  }

  for (let index = unknown.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    [unknown[index], unknown[swap]] = [unknown[swap]!, unknown[index]!];
  }
  const maxNewDetails = 30;
  const selected = unknown.slice(0, maxNewDetails);
  if (selected.length < unknown.length) partial = true;

  let detailFailed = false;
  let cursor = 0;
  const detailWorker = async () => {
    while (cursor < selected.length) {
      const index = cursor++;
      const posting = selected[index]!;
      try {
        const html = await fetchApplicantStackPage(posting.url, board, pace);
        if (html === null) {
          detailFailed = true;
          continue;
        }
        const detail = readJsonLdPostings(html)[0];
        if (!detail?.description) {
          detailFailed = true;
          records.set(posting.id, {
            externalId: posting.id,
            title: posting.title,
            company: source.name,
            description: posting.title,
            url: posting.url,
          });
          continue;
        }
        records.set(posting.id, {
          externalId: posting.id,
          title: detail.title || posting.title,
          company: source.name,
          location: detail.location,
          remote: detail.remote,
          description: detail.description,
          url: posting.url,
          datePosted: detail.datePosted,
        });
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : String(error);
        if (!/\b(?:404|410)\b/.test(message)) detailFailed = true;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(2, selected.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, [...records.values()], {
    observedAt,
    sourceName: source.name,
    sourceUrl: source.targetUrl,
  });
  return partial || detailFailed ? { vacancies, partial: true } : vacancies;
}

function gethiredXmlText(value: string): string {
  let text = value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
  for (let pass = 0; pass < 2; pass += 1) {
    text = text
      .replace(/&#x([0-9a-f]+);/gi, (_match, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
      .replace(/&#([0-9]+);/g, (_match, decimal: string) => String.fromCodePoint(Number(decimal)))
      .replace(/&apos;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/&gt;/g, '>')
      .replace(/&lt;/g, '<')
      .replace(/&amp;/g, '&');
  }
  return text.trim();
}

function gethiredXmlTag(xml: string, tag: string): string {
  const pattern = '<' + tag + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + tag + '\\s*>';
  const match = new RegExp(pattern, 'i').exec(xml);
  return match?.[1] ? gethiredXmlText(match[1]) : '';
}

function gethiredSlug(guid: string): string {
  try {
    const url = new URL(guid, 'https://easyapply.co');
    return /^\/job\/([^/?#]+)\/?$/i.exec(url.pathname)?.[1] ?? '';
  } catch {
    return '';
  }
}

async function fetchGetHiredBoard(
  source: VacancySourceConfig,
  board: string,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9-]+$/i.test(board)) throw new Error('gethired: invalid tenant slug');
  const feedUrl = 'https://' + board.toLowerCase() + '.easyapply.co/rss';
  const target = new URL(source.targetUrl);
  if (
    target.protocol !== 'https:' ||
    target.hostname.toLowerCase() !== board.toLowerCase() + '.easyapply.co' ||
    target.pathname !== '/rss'
  ) {
    throw new Error('gethired: unexpected RSS URL');
  }
  const headers = { ...FETCH_HEADERS, Accept: 'application/rss+xml, application/xml, text/xml' };
  const xml = await withRequestTimeout(JSON_SOURCE_TIMEOUT_MS, async (signal) => {
    const response = await fetch(feedUrl, { headers, redirect: 'manual', signal });
    if (response.status >= 300 && response.status < 400) {
      throw new Error('gethired: feed redirected away from the tenant');
    }
    if (!response.ok) throw unreachableError(response);
    return response.text();
  });
  if (!/<rss(?:\s|>)/i.test(xml) || !/<channel(?:\s|>)/i.test(xml)) {
    throw new Error('gethired: RSS channel missing');
  }

  const items = [...xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item\s*>/gi)];
  const records: Record<string, unknown>[] = [];
  let partial = false;
  for (const match of items) {
    const item = match[1] ?? '';
    const slug = gethiredSlug(gethiredXmlTag(item, 'guid'));
    const title = gethiredXmlTag(item, 'title');
    const description = gethiredXmlTag(item, 'description');
    const location = gethiredXmlTag(item, 'category');
    if (!slug || !title) {
      partial = true;
      continue;
    }
    records.push({
      externalId: slug,
      identifier: slug,
      title,
      company: source.name,
      location,
      remote: /remote/i.test(location),
      description: description || title,
      url: 'https://easyapply.co/job/' + encodeURIComponent(slug),
      datePosted: gethiredXmlTag(item, 'pubDate'),
    });
  }
  const vacancies = normalizeJsonSource(source.id, records, {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: feedUrl,
  });
  if (vacancies.length !== records.length) partial = true;
  return partial ? { vacancies, partial: true } : vacancies;
}

let bizneoNextAt = 0;
let bizneoRequestQueue = Promise.resolve();

async function paceBizneoRequest(deps: MultiSourceFetcherDeps): Promise<void> {
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? defaultSleep;
  const queued = bizneoRequestQueue.then(async () => {
    const delay = Math.max(0, bizneoNextAt - now());
    if (delay > 0) await sleep(delay);
    bizneoNextAt = now() + 500;
  });
  bizneoRequestQueue = queued.then(() => undefined, () => undefined);
  await queued;
}

function bizneoListingTotal(html: string): number | undefined {
  const text = avaturePlainText(html);
  const match = /Tenemos\s+([0-9.,]+)\s+ofertas/i.exec(text);
  if (match?.[1]) {
    const count = Number(match[1].replace(/[.,]/g, ''));
    return Number.isFinite(count) ? count : undefined;
  }
  return /no tenemos vacantes disponibles/i.test(text) ? 0 : undefined;
}

function bizneoFieldValue(html: string, labels: readonly string[]): string {
  const opening = /<div\b[^>]*\btitle=["']([^"']+)["'][^>]*>/gi;
  let match: RegExpExecArray | null;
  while ((match = opening.exec(html)) !== null) {
    const label = avaturePlainText(match[1] ?? '');
    if (!labels.some((candidate) => candidate.toLowerCase() === label.toLowerCase())) continue;
    const inner = elementInnerHtml(html, 'div', match);
    if (!inner) continue;
    const spans = [...inner.content.matchAll(/<span\b[^>]*>([\s\S]*?)<\/span\s*>/gi)]
      .map((item) => avaturePlainText(item[1] ?? ''))
      .filter(Boolean);
    return spans.join(', ');
  }
  return '';
}

function bizneoPostingRecord(
  html: string,
  source: VacancySourceConfig,
  link: AtsHtmlBoardLink,
): Record<string, unknown> | undefined {
  const structured = readJsonLdPostings(html)[0];
  if (structured?.title) {
    return {
      externalId: link.id,
      title: structured.title,
      company: source.name,
      location: structured.location,
      remote: structured.remote,
      description: structured.description,
      url: link.url,
      datePosted: structured.datePosted,
    };
  }
  const titleHtml = /<h1\b[^>]*>([\s\S]*?)<\/h1\s*>/i.exec(html)?.[1] ?? '';
  const title = titleHtml || avatureMetaValue(html, 'og:title');
  const sections = avatureClassElements(html, 'general-content');
  const location = bizneoFieldValue(html, ['Ubicación', 'Localização', 'Località', 'Location']);
  const mode = bizneoFieldValue(html, ['Modalidad de trabajo', 'Modalidade de trabalho', 'Modalità di lavoro', 'Work modality']);
  if (!title || sections.length === 0) return undefined;
  return {
    externalId: link.id,
    title,
    company: source.name,
    location,
    remote: /teletrabajo|teletrabalho|telelavoro|remote/i.test(avaturePlainText(mode)),
    description: sections.join('\n'),
    url: link.url,
  };
}

async function fetchBizneoBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9.-]+$/i.test(board) || !board.includes('.') || board === 'bizneo.com' || board.endsWith('.bizneo.com')) {
    throw new Error('bizneo: board must be an employer careers-site host');
  }
  const base = new URL('https://' + board + '/jobs?page=1');
  const target = new URL(source.targetUrl);
  if (
    target.protocol !== 'https:' ||
    target.hostname.toLowerCase() !== board.toLowerCase() ||
    target.pathname !== '/jobs'
  ) {
    throw new Error('bizneo: unexpected public listing URL');
  }

  await paceBizneoRequest(deps);
  const firstHtml = await fetchAtsHtmlPage(base.toString(), deps);
  const total = bizneoListingTotal(firstHtml);
  const firstLinks = htmlBoardLinks(firstHtml, base, 'bizneo');
  if (total === 0) return [];
  if (total === undefined && firstLinks.length === 0) {
    throw new Error('bizneo: first listing page has neither cards nor a stated count');
  }
  if (firstLinks.length === 0) throw new Error('bizneo: listing states openings but has no cards');

  const links = new Map<string, AtsHtmlBoardLink>();
  for (const link of firstLinks) links.set(link.id, link);
  const pageSize = firstLinks.length;
  const maxPages = 100;
  const expected = total ?? Number.POSITIVE_INFINITY;
  const pageCount = Number.isFinite(expected) ? Math.min(maxPages, Math.ceil(expected / pageSize)) : maxPages;
  let partial = Number.isFinite(expected) && expected > maxPages * pageSize;
  let pagesRead = 1;

  for (let page = 2; page <= pageCount; page += 1) {
    const pageUrl = new URL(base);
    pageUrl.searchParams.set('page', String(page));
    let html: string;
    try {
      await paceBizneoRequest(deps);
      html = await fetchAtsHtmlPage(pageUrl.toString(), deps);
    } catch {
      partial = true;
      break;
    }
    const pageTotal = bizneoListingTotal(html);
    if (total !== undefined && pageTotal !== undefined && pageTotal !== total) partial = true;
    const pageLinks = htmlBoardLinks(html, pageUrl, 'bizneo');
    if (pageLinks.length === 0) break;
    const before = links.size;
    for (const link of pageLinks) {
      if (!links.has(link.id)) links.set(link.id, link);
    }
    pagesRead = page;
    if (Number.isFinite(expected) && links.size >= expected) break;
    if (links.size === before) {
      partial = true;
      break;
    }
    if (page === pageCount && pageCount === maxPages) partial = true;
  }
  if (Number.isFinite(expected) && links.size !== expected) partial = true;
  if (!Number.isFinite(expected) && pagesRead === maxPages) partial = true;

  const records = new Map<string, Record<string, unknown>>();
  const unknown: AtsHtmlBoardLink[] = [];
  for (const link of links.values()) {
    const known = deps.getKnownVacancy?.(source.id + ':' + link.id);
    const description =
      known?.fullDescription ||
      (known?.description && known.description !== known.title ? known.description : '');
    if (known && description) {
      records.set(link.id, {
        externalId: link.id,
        title: known.title,
        company: source.name,
        location: known.location,
        remote: known.isRemote ?? false,
        description,
        url: known.url || link.url,
        datePosted: known.publishedAt,
      });
    } else {
      unknown.push(link);
    }
  }
  for (let index = unknown.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    [unknown[index], unknown[swap]] = [unknown[swap]!, unknown[index]!];
  }
  const selected = unknown.slice(0, 150);
  if (selected.length < unknown.length) partial = true;
  let detailFailed = false;
  let cursor = 0;
  const detailWorker = async () => {
    while (cursor < selected.length) {
      const index = cursor++;
      const link = selected[index]!;
      try {
        await paceBizneoRequest(deps);
        const html = await fetchAtsHtmlPage(link.url, deps);
        const record = bizneoPostingRecord(html, source, link);
        if (!record) {
          detailFailed = true;
          continue;
        }
        records.set(link.id, record);
      } catch {
        detailFailed = true;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(2, selected.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, [...records.values()], {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: source.targetUrl,
  });
  return partial || detailFailed ? { vacancies, partial: true } : vacancies;
}

function inhireTitleSlug(title: string): string {
  const slug = title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'vaga';
}

async function fetchInhireBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9-]+$/i.test(board)) throw new Error('inhire: invalid tenant slug');
  const listUrl = 'https://api.inhire.app/job-posts/public/pages';
  const target = new URL(source.targetUrl);
  if (target.protocol !== 'https:' || target.hostname !== 'api.inhire.app' || target.pathname !== '/job-posts/public/pages') {
    throw new Error('inhire: unexpected public API URL');
  }
  const headers = { 'X-Tenant': board };
  const result = await fetchJsonPayload({ url: listUrl, headers }, deps.fetchWithStealth);
  const payload = objectRecord(result.payload);
  if (!Array.isArray(payload.jobsPage)) throw new Error('inhire: listing omitted jobsPage');
  const listings = payload.jobsPage.map(objectRecord);
  const records = new Map<string, Record<string, unknown>>();
  const unknown: Array<{ id: string; title: string; location: string; workplaceType: string }> = [];
  let partial = false;

  for (const item of listings) {
    const id = gupyText(item.jobId);
    const title = gupyText(item.displayName);
    if (!id || !title) {
      partial = true;
      continue;
    }
    const known = deps.getKnownVacancy?.(source.id + ':' + id);
    const description =
      known?.fullDescription ||
      (known?.description && known.description !== known.title ? known.description : '');
    if (known && description) {
      records.set(id, {
        externalId: id,
        title: known.title || title,
        company: known.company || source.name,
        location: known.location || gupyText(item.location),
        remote: known.isRemote ?? /remote|remoto/i.test(gupyText(item.workplaceType)),
        description,
        employmentType: known.employmentType,
        url: known.url || 'https://' + board + '.inhire.app/vagas/' + encodeURIComponent(id) + '/' + inhireTitleSlug(title),
        datePosted: known.publishedAt,
      });
    } else {
      unknown.push({
        id,
        title,
        location: gupyText(item.location),
        workplaceType: gupyText(item.workplaceType),
      });
    }
  }

  for (let index = unknown.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    [unknown[index], unknown[swap]] = [unknown[swap]!, unknown[index]!];
  }
  const selected = unknown.slice(0, 150);
  if (selected.length < unknown.length) partial = true;

  let detailFailed = false;
  let cursor = 0;
  const detailWorker = async () => {
    while (cursor < selected.length) {
      const index = cursor++;
      const item = selected[index]!;
      const url = 'https://api.inhire.app/job-posts/public/pages/' + encodeURIComponent(item.id);
      try {
        const detail = objectRecord((await fetchJsonPayload({ url, headers }, deps.fetchWithStealth)).payload);
        const description = gupyText(detail.description);
        if (!description) detailFailed = true;
        records.set(item.id, {
          externalId: item.id,
          title: item.title,
          company: source.name,
          location: item.location,
          remote: /remote|remoto/i.test(item.workplaceType),
          description: description || item.title,
          url: 'https://' + board + '.inhire.app/vagas/' + encodeURIComponent(item.id) + '/' + inhireTitleSlug(item.title),
          datePosted: gupyText(detail.publishedAt) || gupyText(detail.createdAt),
        });
      } catch {
        detailFailed = true;
        records.set(item.id, {
          externalId: item.id,
          title: item.title,
          company: source.name,
          location: item.location,
          remote: /remote|remoto/i.test(item.workplaceType),
          description: item.title,
          url: 'https://' + board + '.inhire.app/vagas/' + encodeURIComponent(item.id) + '/' + inhireTitleSlug(item.title),
        });
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(2, selected.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, [...records.values()], {
    observedAt: result.observedAt,
    sourceName: source.name,
    sourceUrl: listUrl,
  });
  return partial || detailFailed ? { vacancies, partial: true } : vacancies;
}

const FEISHU_JOBS_USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

function feishuNodeUnder(value: unknown, ids: ReadonlySet<string>): boolean {
  let node = objectRecord(value);
  for (let depth = 0; depth < 12 && Object.keys(node).length > 0; depth += 1) {
    if (ids.has(gupyText(node.id))) return true;
    node = objectRecord(node.parent);
  }
  return false;
}

async function fetchFeishujobsBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  const validHost = board === 'jobs.bytedance.com' || /^[a-z0-9-]+\.jobs\.feishu\.cn$/i.test(board);
  if (!validHost) throw new Error('feishujobs: board must be jobs.bytedance.com or a tenant.jobs.feishu.cn host');
  const filterUrl = 'https://' + board + '/api/v1/config/job/filters/2';
  const target = new URL(source.targetUrl);
  if (target.protocol !== 'https:' || target.hostname.toLowerCase() !== board.toLowerCase() || target.pathname !== '/api/v1/config/job/filters/2') {
    throw new Error('feishujobs: unexpected public filter URL');
  }
  const headers = { 'User-Agent': FEISHU_JOBS_USER_AGENT };
  const filterResult = await fetchJsonPayload({ url: filterUrl, headers }, deps.fetchWithStealth);
  const filterRoot = objectRecord(filterResult.payload);
  const filterData = objectRecord(filterRoot.data);
  if (Number(filterRoot.code) !== 0 || !Array.isArray(filterData.job_type_list)) {
    throw new Error('feishujobs: filter response omitted job_type_list');
  }
  const categoryIds = new Set<string>();
  for (const raw of filterData.job_type_list) {
    const node = objectRecord(raw);
    if (gupyText(node.en_name) === 'R&D' || gupyText(node.name) === '研发') {
      const id = gupyText(node.id);
      if (id) categoryIds.add(id);
    }
  }
  if (categoryIds.size === 0) throw new Error('feishujobs: tenant exposes no R&D category');
  const categoryList = [...categoryIds].sort();
  const posts = new Map<string, Record<string, unknown>>();
  let partial = false;
  let observedAt = filterResult.observedAt;

  for (const hire of ['1', '2']) {
    let count = -1;
    let read = 0;
    for (let offset = 0; count < 0 || offset < count; offset += 500) {
      const result = await fetchJsonPayload({
        url: 'https://' + board + '/api/v1/search/job/posts',
        method: 'POST',
        headers,
        body: {
          limit: 500,
          offset,
          job_category_id_list: categoryList,
          recruitment_id_list: [hire],
        },
      }, deps.fetchWithStealth);
      observedAt = result.observedAt;
      const root = objectRecord(result.payload);
      const data = objectRecord(root.data);
      const rows = Array.isArray(data.job_post_list) ? data.job_post_list : [];
      const nextCount = Number(data.count);
      if (Number(root.code) !== 0 || !Number.isFinite(nextCount) || nextCount < 0) {
        throw new Error('feishujobs: search response omitted count');
      }
      if (nextCount >= 10_000) {
        throw new Error('feishujobs: search count reached the provider result window');
      }
      if (count < 0) count = nextCount;
      else if (count !== nextCount) {
        partial = true;
        break;
      }
      if (count > 0 && rows.length === 0) {
        partial = true;
        break;
      }
      for (const raw of rows) {
        const post = objectRecord(raw);
        if (!feishuNodeUnder(post.job_category, categoryIds) || !feishuNodeUnder(post.recruit_type, new Set([hire]))) {
          throw new Error('feishujobs: search ignored its category or hire-type filter');
        }
        const id = gupyText(post.id);
        const title = gupyText(post.title);
        if (!id || !title) {
          partial = true;
          continue;
        }
        const cities = Array.isArray(post.city_list)
          ? post.city_list.map((city) => {
              const value = objectRecord(city);
              return gupyText(value.en_name) || gupyText(value.name);
            }).filter(Boolean).map((city) => city.replace(/ \(China\)$/, ''))
          : [];
        const info = objectRecord(post.job_post_info);
        const addresses = Array.isArray(info.address_list) ? info.address_list : [];
        const countries = [...new Set(addresses.map((address) => {
          const country = objectRecord(objectRecord(address).country);
          const name = gupyText(country.en_name);
          const known: Record<string, string> = {
            'Chinese Mainland': 'cn',
            'Hong Kong, China': 'hk',
            'Macao, China': 'mo',
            'Taiwan, China': 'tw',
          };
          return known[name] || name.toLowerCase();
        }).filter(Boolean))];
        const description = [
          gupyText(post.description),
          gupyText(post.requirement),
        ].filter(Boolean).join('\n\n');
        const publishTime = Number(post.publish_time);
        const datePosted = Number.isFinite(publishTime) && publishTime > 0
          ? new Date(publishTime).toISOString()
          : '';
        const url = board === 'jobs.bytedance.com'
          ? 'https://' + board + (hire === '2' ? '/campus/position/' : '/experienced/position/') + encodeURIComponent(id) + '/detail'
          : 'https://' + board + '/index/position/' + encodeURIComponent(id) + '/detail';
        posts.set(id, {
          externalId: id,
          identifier: id,
          title,
          company: source.name,
          location: cities.join('; '),
          remote: false,
          description: description || title,
          url,
          datePosted,
          ...(hire === '2' && gupyText(objectRecord(post.recruit_type).en_name) === 'Intern'
            ? { employmentType: 'internship' }
            : hire === '2' && gupyText(objectRecord(post.recruit_type).en_name) === 'Regular'
              ? { experienceLevel: 'junior' }
              : {}),
          ...(countries.length ? { countryCodes: countries } : {}),
        });
      }
      read += rows.length;
      if (rows.length < 500) break;
    }
    if (read < count) partial = true;
  }

  const vacancies = normalizeJsonSource(source.id, [...posts.values()], {
    observedAt,
    sourceName: source.name,
    sourceUrl: filterUrl,
  });
  return partial ? { vacancies, partial: true } : vacancies;
}

async function fetchDvinciBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i.test(board)) {
    throw new Error('dvinci: board must be a public careers host');
  }
  const url = 'https://' + board.toLowerCase() + '/jobPublication/list.json';
  const target = new URL(source.targetUrl);
  if (target.protocol !== 'https:' || target.hostname.toLowerCase() !== board.toLowerCase() || target.pathname !== '/jobPublication/list.json') {
    throw new Error('dvinci: unexpected public listing URL');
  }
  const result = await fetchJsonPayload({ url }, deps.fetchWithStealth);
  if (!Array.isArray(result.payload)) throw new Error('dvinci: listing was not a publication array');
  const publications = result.payload.map(objectRecord);
  const groups = new Map<string, Array<{ index: number; publication: Record<string, unknown> }>>();
  publications.forEach((publication, index) => {
    const opening = objectRecord(publication.jobOpening);
    const openingId = gupyText(opening.id);
    if (!openingId) return;
    const group = groups.get(openingId) ?? [];
    group.push({ index, publication });
    groups.set(openingId, group);
  });
  const drop = new Set<number>();
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const languages = new Set(group.map(({ publication }) => gupyText(publication.language).toLowerCase()));
    if (languages.size !== group.length) continue;
    const keep = [...group].sort((a, b) => Number(a.publication.id) - Number(b.publication.id))[0]!;
    for (const item of group) if (item.index !== keep.index) drop.add(item.index);
  }

  const records: Record<string, unknown>[] = [];
  let partial = false;
  publications.forEach((publication, index) => {
    if (drop.has(index)) return;
    const id = gupyText(publication.id);
    const title = gupyText(publication.position);
    const jobUrl = gupyText(publication.jobPublicationURL);
    const opening = objectRecord(publication.jobOpening);
    if (!id || !title || !jobUrl || Object.keys(opening).length === 0) {
      partial = true;
      return;
    }

    const rendered = objectRecord(publication.renderedContent);
    const sections: string[] = [];
    for (const name of ['introduction', 'tasks', 'profile', 'weOffer', 'additionalInformation']) {
      const section = objectRecord(rendered[name]);
      const text = gupyText(section.body);
      if (!text) continue;
      const heading = gupyText(section.headline);
      sections.push((heading ? '<h3>' + heading + '</h3>' : '') + text);
    }
    const description = sections.length
      ? sections.join('\n')
      : [
          gupyText(publication.introduction),
          gupyText(publication.tasks),
          gupyText(publication.profile),
          gupyText(publication.weOffer),
          gupyText(publication.closingText),
        ].filter(Boolean).join('\n');

    const locations = Array.isArray(opening.locations) ? opening.locations : [];
    const locationParts: string[] = [];
    for (const rawLocation of locations) {
      const item = objectRecord(rawLocation);
      const address = objectRecord(item.address);
      const country = objectRecord(item.country);
      const name = gupyText(item.name) || gupyText(address.city);
      const value = [name, gupyText(country.name)].filter(Boolean).join(', ');
      if (value && !locationParts.includes(value)) locationParts.push(value);
    }

    const workingTimes = Array.isArray(opening.workingTimes) ? opening.workingTimes : [];
    let employmentType = '';
    if (workingTimes.length === 1) {
      const internalName = gupyText(objectRecord(workingTimes[0]).internalName).toUpperCase();
      if (internalName === 'FULL_TIME' || internalName === 'VOLLZEIT') employmentType = 'full_time';
      if (internalName === 'PART_TIME' || internalName === 'TEILZEIT') employmentType = 'part_time';
    }
    const datePosted = gupyText(publication.startDate) || gupyText(opening.createdDate);
    records.push({
      externalId: id,
      identifier: id,
      title,
      company: gupyText(objectRecord(opening.company).name) || source.name,
      location: locationParts.join('; '),
      remote: false,
      description: description || title,
      employmentType,
      url: jobUrl,
      datePosted,
    });
  });
  const vacancies = normalizeJsonSource(source.id, records, {
    observedAt: result.observedAt,
    sourceName: source.name,
    sourceUrl: url,
  });
  return partial ? { vacancies, partial: true } : vacancies;
}

async function fetchTraffitBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9-]+$/i.test(board)) throw new Error('traffit: invalid tenant slug');
  const host = board.toLowerCase() + '.traffit.com';
  const base = 'https://' + host + '/public/an/list/';
  const target = new URL(source.targetUrl);
  if (target.protocol !== 'https:' || target.hostname.toLowerCase() !== host || target.pathname !== '/public/an/list/') {
    throw new Error('traffit: unexpected public listing URL');
  }

  const pageSize = 100;
  const maxPages = 500;
  const items: unknown[] = [];
  let total = -1;
  let observedAt = new Date().toISOString();
  let partial = false;
  for (let page = 0; page < maxPages; page += 1) {
    const url = new URL(base);
    url.searchParams.set('limit', String(pageSize));
    url.searchParams.set('offset', String(page * pageSize));
    let result: { payload: unknown; observedAt: string };
    try {
      result = await fetchJsonPayload({ url: url.toString() }, deps.fetchWithStealth);
    } catch (error: unknown) {
      if (page === 0) throw error;
      partial = true;
      break;
    }
    observedAt = result.observedAt;
    const response = objectRecord(result.payload);
    const pageItems = Array.isArray(response.items) ? response.items : [];
    const count = Number(response.count);
    if (!Number.isFinite(count) || count < 0) throw new Error('traffit: listing omitted count');
    if (total < 0) total = count;
    else if (count !== total) partial = true;
    items.push(...pageItems);
    if (items.length >= total || pageItems.length === 0) {
      if (items.length !== total) partial = true;
      break;
    }
    if (page === maxPages - 1) partial = true;
  }
  if (total < 0) throw new Error('traffit: listing did not return a page');
  if (items.length !== total) partial = true;

  const unique = new Map<string, Record<string, unknown>>();
  for (const raw of items) {
    const item = objectRecord(raw);
    const id = gupyText(item.advertId) || gupyText(item.advertPublishId);
    if (!id) {
      partial = true;
      continue;
    }
    if (unique.has(id)) continue;
    const title = gupyText(item.title) || gupyText(item.name);
    if (!title) {
      partial = true;
      continue;
    }
    let location = '';
    const rawGeo = gupyText(item.geolocation);
    if (rawGeo) {
      try {
        const geo = objectRecord(JSON.parse(rawGeo));
        location = [gupyText(geo.locality), gupyText(geo.region1), gupyText(geo.country)].filter(Boolean).join(', ');
      } catch {
        partial = true;
      }
    }
    const job = objectRecord(item.job);
    const remoteStatuses = Array.isArray(job.remoteStatus) ? job.remoteStatus.map(gupyText).filter(Boolean) : [];
    const remote = remoteStatuses.length === 1 && /remote/i.test(remoteStatuses[0]!);
    const validStart = Number(item.validStart);
    const datePosted = Number.isFinite(validStart) && validStart > 0
      ? new Date(validStart * 1_000).toISOString()
      : '';
    const canonical = gupyText(item.url);
    const url = /^https?:\/\//i.test(canonical)
      ? canonical
      : 'https://' + host + '/public/an/' + encodeURIComponent(id);
    unique.set(id, {
      externalId: id,
      identifier: id,
      title,
      company: source.name,
      location,
      remote,
      description: gupyText(item.description) || title,
      url,
      datePosted,
    });
  }

  const vacancies = normalizeJsonSource(source.id, [...unique.values()], {
    observedAt,
    sourceName: source.name,
    sourceUrl: base,
  });
  return partial || unique.size !== total ? { vacancies, partial: true } : vacancies;
}

let talentsoftVendorNextAt = 0;
let talentsoftVendorQueue = Promise.resolve();

async function paceTalentsoftVendor(deps: MultiSourceFetcherDeps): Promise<void> {
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? defaultSleep;
  const queued = talentsoftVendorQueue.then(async () => {
    const delay = Math.max(0, talentsoftVendorNextAt - now());
    if (delay > 0) await sleep(delay);
    talentsoftVendorNextAt = now() + 334;
  });
  talentsoftVendorQueue = queued.then(() => undefined, () => undefined);
  await queued;
}

function createTalentsoftPacer(deps: MultiSourceFetcherDeps): () => Promise<void> {
  let siteNextAt = 0;
  let siteQueue = Promise.resolve();
  return async () => {
    const now = deps.now ?? Date.now;
    const sleep = deps.sleep ?? defaultSleep;
    await paceTalentsoftVendor(deps);
    const queued = siteQueue.then(async () => {
      const delay = Math.max(0, siteNextAt - now());
      if (delay > 0) await sleep(delay);
      siteNextAt = now() + 1_000;
    });
    siteQueue = queued.then(() => undefined, () => undefined);
    await queued;
  };
}

function talentsoftTotal(html: string): number | undefined {
  const block = /<[^>]*id=["'][^"']*_Pagination_TotalOffers["'][^>]*>([\s\S]*?)<\/[^>]+>/i.exec(html)?.[1] ?? '';
  const digits = block.replace(/<[^>]*>/g, ' ').replace(/[^\d]/g, '');
  if (digits) return Number(digits);
  return /_NoResult_NoResult/.test(html) ? 0 : undefined;
}

function talentsoftElementHtml(html: string, id: string): string {
  const marker = new RegExp('id=["\\x27]' + id + '["\\x27]', 'i').exec(html);
  if (!marker || marker.index === undefined) return '';
  const openStart = html.lastIndexOf('<', marker.index);
  const openEnd = html.indexOf('>', marker.index);
  if (openStart < 0 || openEnd < 0) return '';
  const openingTag = html.slice(openStart, openEnd + 1);
  const tagName = /^<([a-z0-9:-]+)/i.exec(openingTag)?.[1];
  if (!tagName) return '';
  const tail = html.slice(openStart);
  const opening = new RegExp('^<' + tagName + '\\b[^>]*>', 'i').exec(tail);
  if (!opening) return '';
  return elementInnerHtml(tail, tagName, opening)?.content ?? '';
}

async function fetchTalentsoftPage(
  rawUrl: string,
  board: string,
  pace: () => Promise<void>,
): Promise<string | null> {
  const url = new URL(rawUrl);
  if (
    url.protocol !== 'https:' ||
    url.hostname.toLowerCase() !== board.toLowerCase() ||
    !url.pathname.startsWith('/offre-de-emploi/')
  ) {
    throw new Error('talentsoft: refusing a URL outside the public listing/posting paths');
  }
  await pace();
  return withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) => {
    const response = await fetch(url.toString(), {
      headers: { ...FETCH_HEADERS, Accept: 'text/html,application/xhtml+xml' },
      redirect: 'manual',
      signal,
    });
    if (response.status >= 300 && response.status < 400) return null;
    if (!response.ok) throw unreachableError(response);
    return response.text();
  });
}

async function fetchTalentsoftBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i.test(board)) {
    throw new Error('talentsoft: board must be a public careers host');
  }
  const listingPath = '/offre-de-emploi/liste-toutes-offres.aspx';
  const base = new URL('https://' + board + listingPath);
  const target = new URL(source.targetUrl);
  if (
    target.protocol !== 'https:' ||
    target.hostname.toLowerCase() !== board.toLowerCase() ||
    target.pathname !== listingPath ||
    target.searchParams.get('all') !== '1' ||
    target.searchParams.get('mode') !== 'list'
  ) {
    throw new Error('talentsoft: unexpected public listing URL');
  }
  const pace = createTalentsoftPacer(deps);
  const firstUrl = new URL(base);
  firstUrl.searchParams.set('all', '1');
  firstUrl.searchParams.set('mode', 'list');
  firstUrl.searchParams.set('page', '1');
  const firstHtml = await fetchTalentsoftPage(firstUrl.toString(), board, pace);
  if (firstHtml === null) throw new Error('talentsoft: listing redirected');
  const total = talentsoftTotal(firstHtml);
  if (total === undefined) throw new Error('talentsoft: listing omitted total count');
  if (total === 0) return [];

  const firstLinks = htmlBoardLinks(firstHtml, firstUrl, 'talentsoft');
  const pageSize = firstLinks.length;
  if (pageSize === 0) throw new Error('talentsoft: listing states jobs but links none');
  const targetCount = Math.min(total, 1_000);
  let partial = total > targetCount;
  const links = new Map<string, AtsHtmlBoardLink>();
  for (const link of firstLinks) links.set(link.id, link);
  const pageCount = Math.min(250, Math.ceil(targetCount / pageSize));
  let pagesRead = 1;

  for (let page = 2; page <= pageCount; page += 1) {
    const pageUrl = new URL(base);
    pageUrl.searchParams.set('all', '1');
    pageUrl.searchParams.set('mode', 'list');
    pageUrl.searchParams.set('page', String(page));
    let html: string | null;
    try {
      html = await fetchTalentsoftPage(pageUrl.toString(), board, pace);
    } catch {
      partial = true;
      break;
    }
    if (html === null) {
      partial = true;
      break;
    }
    const pageTotal = talentsoftTotal(html);
    if (pageTotal !== total) partial = true;
    const pageLinks = htmlBoardLinks(html, pageUrl, 'talentsoft');
    const before = links.size;
    for (const link of pageLinks) {
      if (!links.has(link.id)) links.set(link.id, link);
    }
    pagesRead = page;
    if (links.size >= targetCount) break;
    if (pageLinks.length === 0 || links.size === before) {
      partial = true;
      break;
    }
  }
  if (links.size < targetCount || pagesRead < pageCount && !partial) partial = true;

  const records = new Map<string, Record<string, unknown>>();
  const unknown: AtsHtmlBoardLink[] = [];
  for (const link of links.values()) {
    const known = deps.getKnownVacancy?.(source.id + ':' + link.id);
    const description =
      known?.fullDescription ||
      (known?.description && known.description !== known.title ? known.description : '');
    if (known && description) {
      records.set(link.id, {
        externalId: link.id,
        title: known.title,
        company: source.name,
        location: known.location,
        remote: known.isRemote ?? false,
        description,
        url: known.url || link.url,
        datePosted: known.publishedAt,
      });
    } else {
      unknown.push(link);
    }
  }
  for (let index = unknown.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    [unknown[index], unknown[swap]] = [unknown[swap]!, unknown[index]!];
  }
  const maxNewDetails = 150;
  const selected = unknown.slice(0, maxNewDetails);
  if (selected.length < unknown.length) partial = true;

  let detailFailed = false;
  let cursor = 0;
  const detailWorker = async () => {
    while (cursor < selected.length) {
      const index = cursor++;
      const link = selected[index]!;
      try {
        const html = await fetchTalentsoftPage(link.url, board, pace);
        if (html === null) continue;
        const description = talentsoftElementHtml(html, 'contenu-ficheoffre');
        const title = talentsoftElementHtml(html, 'fldjobdescription_jobtitle');
        const location =
          talentsoftElementHtml(html, 'fldlocation_joblocation') ||
          talentsoftElementHtml(html, 'fldlocation_location_geographicalareacollection');
        if (!description || !title) {
          detailFailed = true;
          continue;
        }
        records.set(link.id, {
          externalId: link.id,
          title,
          company: source.name,
          location,
          remote: false,
          description,
          url: link.url,
        });
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : String(error);
        if (!/\b(?:404|410)\b/.test(message)) detailFailed = true;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(2, selected.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, [...records.values()], {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: source.targetUrl,
  });
  return partial || detailFailed ? { vacancies, partial: true } : vacancies;
}


let tenstreetNextAt = 0;
let tenstreetRequestQueue = Promise.resolve();

async function paceTenstreetRequest(deps: MultiSourceFetcherDeps): Promise<void> {
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? defaultSleep;
  const queued = tenstreetRequestQueue.then(async () => {
    const delay = Math.max(0, tenstreetNextAt - now());
    if (delay > 0) await sleep(delay);
    tenstreetNextAt = now() + 500;
  });
  tenstreetRequestQueue = queued.then(() => undefined, () => undefined);
  await queued;
}

async function fetchTenstreetHtml(
  rawUrl: string,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<string | null> {
  const url = new URL(rawUrl);
  const isListing = url.pathname === '/share_app_index.php';
  const isDetail = url.pathname === '/share_app_show_active_jobs.php' &&
    /^[0-9]+$/.test(url.searchParams.get('active_job_id') ?? '');
  if (
    url.protocol !== 'https:' ||
    url.hostname.toLowerCase() !== 'pulse.tenstreet.com' ||
    (!isListing && !isDetail) ||
    url.searchParams.get('company_id') !== board ||
    (isDetail && url.searchParams.get('portal_user_id') !== '1')
  ) {
    throw new Error('tenstreet: refusing a URL outside the public carrier/posting pages');
  }
  await paceTenstreetRequest(deps);
  return withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) => {
    const response = await fetch(url.toString(), {
      headers: { ...FETCH_HEADERS, Accept: 'text/html,application/xhtml+xml' },
      redirect: 'manual',
      signal,
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (location) {
        try {
          if (new URL(location, url).hostname.toLowerCase() !== 'pulse.tenstreet.com') return null;
        } catch {
          return null;
        }
      }
      throw unreachableError(response);
    }
    if (!response.ok) throw unreachableError(response);
    return response.text();
  });
}

function tenstreetListingIds(html: string, board: string): string[] {
  const ids = new Set<string>();
  for (const match of html.matchAll(/share_app_show_active_jobs\.php\?([^'"\s<>]+)/gi)) {
    const query = new URLSearchParams((match[1] ?? '').replace(/&amp;/g, '&'));
    if (query.get('company_id') !== board) continue;
    const id = query.get('active_job_id') ?? '';
    if (/^[0-9]+$/.test(id)) ids.add(id);
  }
  return [...ids];
}

function tenstreetArray(html: string): Record<string, unknown>[] | undefined {
  const marker = /var\s+active_job_array\s*=\s*/.exec(html);
  if (!marker) return undefined;
  const start = marker.index + marker[0].length;
  if (html[start] !== '[') return undefined;
  let depth = 0;
  let inString = false;
  let escaped = false;
  let end = -1;
  for (let index = start; index < html.length; index += 1) {
    const character = html[index]!;
    if (inString) {
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === '"') inString = false;
      continue;
    }
    if (character === '"') inString = true;
    else if (character === '[') depth += 1;
    else if (character === ']') {
      depth -= 1;
      if (depth === 0) {
        end = index;
        break;
      }
    }
  }
  if (end < 0) return undefined;
  try {
    const value: unknown = JSON.parse(html.slice(start, end + 1));
    return Array.isArray(value) ? value.map(objectRecord) : undefined;
  } catch {
    return undefined;
  }
}

function tenstreetPostingRecord(
  html: string,
  board: string,
  postingId: string,
  company: string,
): Record<string, unknown> | undefined {
  const rows = tenstreetArray(html);
  if (!rows || rows.length === 0) return undefined;
  const first = rows[0]!;
  if (gupyText(first.active_job_id) && gupyText(first.active_job_id) !== postingId) return undefined;

  const title = gupyText(first.job_title) || talentsoftElementHtml(html, 'job_title');
  if (!title) return undefined;
  const description =
    rows.map((row) => gupyText(row.job_description)).find(Boolean) ||
    talentsoftElementHtml(html, 'job_description');
  const requirements =
    rows.map((row) => gupyText(row.job_requirements)).find(Boolean) ||
    talentsoftElementHtml(html, 'job_requirements');
  const pay = rows.map((row) => gupyText(row.job_pay)).find(Boolean) ||
    talentsoftElementHtml(html, 'job_pay');
  const pieces = [
    description,
    requirements ? '<h3>Requirements</h3>' + requirements : '',
    pay ? '<h3>Pay</h3><p>' + pay + '</p>' : '',
  ].filter(Boolean);
  const states: string[] = [];
  for (const row of rows) {
    const code = (gupyText(row.location_type) === 'select_states' ? gupyText(row.value) : gupyText(row.state)).toUpperCase();
    if (/^[A-Z]{2}$/.test(code) && !states.includes(code)) states.push(code);
  }
  const location = states.length ? states.join(', ') + ', US' : '';
  const openedAt = '';
  return {
    externalId: postingId,
    title,
    company,
    location,
    remote: false,
    description: pieces.join('\n'),
    url: 'https://pulse.tenstreet.com/share_app_show_active_jobs.php?active_job_id=' +
      postingId + '&company_id=' + board + '&portal_user_id=1',
    datePosted: openedAt,
  };
}

async function fetchTenstreetBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[0-9]+$/.test(board)) throw new Error('tenstreet: board must be the numeric carrier id');
  const listingUrl = 'https://pulse.tenstreet.com/share_app_index.php?company_id=' + board;
  const target = new URL(source.targetUrl);
  if (
    target.protocol !== 'https:' ||
    target.hostname.toLowerCase() !== 'pulse.tenstreet.com' ||
    target.pathname !== '/share_app_index.php' ||
    target.searchParams.get('company_id') !== board
  ) {
    throw new Error('tenstreet: unexpected public carrier URL');
  }
  const listing = await fetchTenstreetHtml(listingUrl, board, deps);
  if (listing === null) throw new Error('tenstreet: carrier page redirected');
  const companyLabel = talentsoftElementHtml(listing, 'carrier_detail_company_name').replace(/<[^>]*>/g, ' ').trim();
  if (!companyLabel) throw new Error('tenstreet: carrier profile missing');
  const ids = tenstreetListingIds(listing, board);
  const records = new Map<string, Record<string, unknown>>();
  const unknown: string[] = [];
  for (const id of ids) {
    const known = deps.getKnownVacancy?.(source.id + ':' + id);
    const description =
      known?.fullDescription ||
      (known?.description && known.description !== known.title ? known.description : '');
    if (known && description) {
      records.set(id, {
        externalId: id,
        title: known.title,
        company: source.name,
        location: known.location,
        remote: known.isRemote ?? false,
        description,
        url: known.url,
        datePosted: known.publishedAt,
      });
    } else {
      unknown.push(id);
    }
  }
  for (let index = unknown.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    [unknown[index], unknown[swap]] = [unknown[swap]!, unknown[index]!];
  }
  const maxNewDetails = 100;
  const selected = unknown.slice(0, maxNewDetails);
  const partial = selected.length < unknown.length;
  let detailFailed = false;
  let cursor = 0;
  const detailWorker = async () => {
    while (cursor < selected.length) {
      const index = cursor++;
      const id = selected[index]!;
      const url = 'https://pulse.tenstreet.com/share_app_show_active_jobs.php?active_job_id=' +
        id + '&company_id=' + board + '&portal_user_id=1';
      try {
        const html = await fetchTenstreetHtml(url, board, deps);
        if (html === null) {
          detailFailed = true;
          continue;
        }
        if (/var\s+active_job_array\s*=\s*null/i.test(html)) continue;
        const record = tenstreetPostingRecord(html, board, id, source.name);
        if (!record) {
          detailFailed = true;
          continue;
        }
        records.set(id, record);
      } catch {
        detailFailed = true;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, selected.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, [...records.values()], {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: listingUrl,
  });
  return partial || detailFailed ? { vacancies, partial: true } : vacancies;
}

function avaturePlainText(fragment: string): string {
  return fragment
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_match, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#([0-9]+);/g, (_match, decimal: string) => String.fromCodePoint(Number(decimal)))
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function avatureMetaValue(html: string, property: string): string {
  for (const match of html.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = match[0] ?? '';
    const key = /\b(?:property|name)\s*=\s*(["'])(.*?)\1/i.exec(tag)?.[2] ?? '';
    if (key.toLowerCase() !== property.toLowerCase()) continue;
    const value = /\bcontent\s*=\s*(["'])(.*?)\1/i.exec(tag)?.[2] ?? '';
    if (value) return avaturePlainText(value);
  }
  return '';
}

function avatureClassElements(html: string, className: string): string[] {
  const out: string[] = [];
  const openings = /<([a-z][a-z0-9:-]*)\b[^>]*class=["']([^"']*)["'][^>]*>/gi;
  let match: RegExpExecArray | null;
  while ((match = openings.exec(html)) !== null) {
    if (!(match[2] ?? '').split(/\s+/).includes(className)) continue;
    const inner = elementInnerHtml(html, match[1]!, match);
    if (!inner) continue;
    out.push(inner.content);
    openings.lastIndex = inner.end;
  }
  return out;
}


function pageupListingLinks(html: string, base: URL): AtsHtmlBoardLink[] {
  const links = new Map<string, AtsHtmlBoardLink>();
  for (const match of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi)) {
    const attrs = match[1] ?? '';
    if (!/\bclass=["'][^"']*\bjob-link\b[^"']*["']/i.test(attrs)) continue;
    const href = /\bhref\s*=\s*(["'])(.*?)\1/i.exec(attrs)?.[2] ?? '';
    if (!href) continue;
    try {
      const url = new URL(href.replace(/&amp;/g, '&'), base);
      if (url.protocol !== 'https:' || url.hostname.toLowerCase() !== base.hostname.toLowerCase()) continue;
      const id = htmlBoardPostingId('pageup', url.pathname);
      if (!id || links.has(id)) continue;
      const title = (match[2] ?? '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
      links.set(id, { id, url: url.toString(), title });
    } catch {
      continue;
    }
  }
  return [...links.values()];
}

const PEOPLEFORCE_MAX_PAGES = 100;
const PEOPLEFORCE_MAX_JOBS = 5_000;

interface PeopleForceListingLink {
  readonly id: string;
  readonly title: string;
  readonly url: string;
}

function peopleforceJobId(pathname: string): string | undefined {
  return /^\/careers\/v\/([0-9]+)(?:-[^/]+)?\/?$/i.exec(pathname)?.[1];
}

function peopleforceListingLinks(html: string, base: URL): PeopleForceListingLink[] {
  const links = new Map<string, PeopleForceListingLink>();
  for (const match of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a\s*>/gi)) {
    const href = (match[1] ?? '').replace(/&amp;/gi, '&');
    const title = gustoHtmlText(match[2] ?? '');
    if (!href || !title) continue;
    try {
      const url = new URL(href, base);
      if (url.protocol !== 'https:' || url.hostname.toLowerCase() !== base.hostname.toLowerCase()) continue;
      const id = peopleforceJobId(url.pathname);
      if (id && !links.has(id)) links.set(id, { id, title, url: url.toString() });
    } catch {
      continue;
    }
  }
  return [...links.values()];
}

function peopleforceHasPageAfter(html: string, page: number): boolean {
  return [...html.matchAll(/href\s*=\s*["'][^"']*[?&]page=(\d+)[^"']*["']/gi)]
    .some((match) => Number(match[1]) > page);
}

function peopleforceDetailField(html: string, label: 'Location' | 'Work type'): string {
  const opening = /<div\b(?=[^>]*\bdata-cy\s*=\s*["']vacancy_meta["'])[^>]*>/i.exec(html);
  if (opening) {
    const row = elementInnerHtml(html, 'div', opening)?.content ?? '';
    const icon = label === 'Location'
      ? /<i\b(?=[^>]*\bclass=["'][^"']*\bfa-map-marker-alt\b[^"']*["'])[^>]*>[\s\S]*?<\/i>((?:(?!<i\b)[\s\S])*)/i
      : /<i\b(?=[^>]*\bclass=["'][^"']*\bfa-clock\b[^"']*["'])[^>]*>[\s\S]*?<\/i>((?:(?!<i\b)[\s\S])*)/i;
    const value = gustoHtmlText(icon.exec(row)?.[1] ?? '');
    if (value) return value;
  }
  for (const match of html.matchAll(/<dt\b[^>]*>([\s\S]*?)<\/dt>\s*<dd\b[^>]*>([\s\S]*?)<\/dd>/gi)) {
    if (gustoHtmlText(match[1] ?? '').toLowerCase() === label.toLowerCase()) {
      return gustoHtmlText(match[2] ?? '');
    }
  }
  return '';
}

function peopleforceDescription(html: string): string {
  for (const opening of html.matchAll(/<div\b(?=[^>]*\bclass=["'][^"']*\b(?:tw-)?col-lg-8\b[^"']*["'])[^>]*>/gi)) {
    const content = elementInnerHtml(html, 'div', opening)?.content ?? '';
    const safeText = content.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ');
    const description = gustoHtmlText(safeText);
    if (description) return description;
  }
  return '';
}

function peopleforceEmploymentType(value: string): string | undefined {
  const normalized = value.trim().toLowerCase().replace(/[-_]/g, ' ');
  if (normalized === 'full time') return 'full_time';
  if (normalized === 'part time') return 'part_time';
  if (['contract', 'freelance', 'temporary'].includes(normalized)) return 'contract';
  if (['intern', 'internship', 'trainee'].includes(normalized)) return 'internship';
  return undefined;
}

function gemText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

const TALENTBREW_RESULTS_QUERY =
  'ActiveFacetID=0&TotalContentResults=&Distance=50&RadiusUnitType=0&Keywords=&Location=' +
  '&ShowRadius=False&IsPagination=False&CustomFacetName=&FacetTerm=&FacetType=0' +
  '&SearchResultsModuleName=Search+Results&SortCriteria=0&SortDirection=0&SearchType=5&PostalCode=' +
  '&ResultsType=0&fc=&fl=&fcf=&afc=&afl=&afcf=';

interface TalentBrewLink {
  readonly id: string;
  readonly title: string;
  readonly url: string;
}

function talentBrewPage(
  fragment: string,
  base: URL,
): { links: TalentBrewLink[]; pages: number } {
  const sectionMatches = [...fragment.matchAll(/<section\b(?=[^>]*\bid=["']search-results["'])[^>]*>[\s\S]*?<\/section\s*>/gi)];
  if (sectionMatches.length !== 1) throw new Error('talentbrew: search-results section missing or duplicated');
  const section = sectionMatches[0]![0];
  const opening = /<section\b(?=[^>]*\bid=["']search-results["'])[^>]*>/i.exec(section)?.[0] ?? '';
  const pages = Number(/data-total-pages=["'](\d+)["']/i.exec(opening)?.[1]);
  if (!Number.isInteger(pages) || pages < 1 || pages > 100) throw new Error('talentbrew: invalid page count');

  const links = new Map<string, TalentBrewLink>();
  for (const match of section.matchAll(/<a\b[^>]*>/gi)) {
    const tag = match[0];
    const id = /\bdata-job-id=["']([^"']+)["']/i.exec(tag)?.[1]?.trim() ?? '';
    const href = /\bhref\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]?.replace(/&amp;/gi, '&') ?? '';
    if (!/^[a-z0-9_-]+$/i.test(id) || !href || links.has(id)) continue;
    try {
      const url = new URL(href, base);
      if (url.protocol !== 'https:' || url.hostname.toLowerCase() !== base.hostname.toLowerCase()) continue;
      const start = (match.index ?? 0) + tag.length;
      const end = section.indexOf('</a', start);
      const title = end >= 0 ? gustoHtmlText(section.slice(start, end)) : '';
      links.set(id, { id, title, url: url.toString() });
    } catch {
      continue;
    }
  }
  return { links: [...links.values()], pages };
}

function talentBrewFallback(
  html: string,
  link: TalentBrewLink,
): { title: string; description: string; location: string } {
  const pattern = new RegExp(
    '<([a-z][a-z0-9]*)\\b(?=[^>]*\\bdata-selector-name=["\\\']jobdetails["\\\'])(?=[^>]*\\bdata-job-id=["\\\']' +
      link.id + '["\\\'])[^>]*>',
    'i',
  );
  const opening = pattern.exec(html);
  if (!opening) return { title: link.title, description: '', location: '' };
  const section = elementInnerHtml(html, opening[1]!, opening)?.content ?? '';
  const titleHtml = /<h1\b[^>]*>([\s\S]*?)<\/h1\s*>/i.exec(section)?.[1] ?? '';
  const descriptionOpening = /<([a-z][a-z0-9]*)\b(?=[^>]*\bclass=["'][^"']*\bats-description\b[^"']*["'])[^>]*>/i.exec(section);
  const descriptionHtml = descriptionOpening
    ? elementInnerHtml(section, descriptionOpening[1]!, descriptionOpening)?.content ?? ''
    : '';
  const locationHtml = /<[^>]*class=["'][^"']*\bajd_header__location\b[^"']*["'][^>]*>([\s\S]*?)<\/[^>]+>/i.exec(section)?.[1] ?? '';
  return {
    title: gustoHtmlText(titleHtml) || link.title,
    description: gustoHtmlText(descriptionHtml),
    location: gustoHtmlText(locationHtml),
  };
}

async function fetchTalentBrewBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  const parts = board.toLowerCase().split('/');
  const host = parts[0] ?? '';
  const locale = parts[1] ?? '';
  if (
    parts.length > 2 ||
    !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(host) ||
    (locale && !/^[a-z]{2}(?:-[a-z]{2})?$/i.test(locale))
  ) throw new Error('talentbrew: board must be a careers host with optional locale');
  const base = new URL('https://' + host + (locale ? '/' + locale + '/' : '/'));
  const target = new URL(source.targetUrl);
  const expectedPath = '/' + (locale ? locale + '/' : '') + 'search-jobs/results';
  if (target.protocol !== 'https:' || target.hostname.toLowerCase() !== host || target.pathname !== expectedPath) {
    throw new Error('talentbrew: unexpected search endpoint');
  }

  const links = new Map<string, TalentBrewLink>();
  let totalPages: number | undefined;
  let partial = false;
  let listingComplete = false;
  for (let page = 1; page <= 100; page += 1) {
    const url = 'https://' + host + (locale ? '/' + locale : '') +
      '/search-jobs/results?CurrentPage=' + String(page) + '&RecordsPerPage=100&' + TALENTBREW_RESULTS_QUERY;
    let fragment: string;
    try {
      fragment = await withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) => {
        const response = await fetch(url, {
          headers: { ...FETCH_HEADERS, Accept: 'application/json' },
          signal,
        });
        if (!response.ok) throw unreachableError(response);
        const payload = objectRecord(JSON.parse(await readAtsBody(response)) as unknown);
        return gemText(payload.results);
      });
    } catch (error: unknown) {
      if (page === 1) throw error;
      partial = true;
      break;
    }
    let parsed: ReturnType<typeof talentBrewPage>;
    try {
      parsed = talentBrewPage(fragment, base);
    } catch (error: unknown) {
      if (page === 1) throw error;
      partial = true;
      break;
    }
    if (totalPages === undefined) totalPages = parsed.pages;
    else if (totalPages !== parsed.pages) {
      partial = true;
      break;
    }
    let added = 0;
    for (const link of parsed.links) {
      if (links.has(link.id)) continue;
      links.set(link.id, link);
      added += 1;
    }
    if (added === 0 && parsed.pages > 1) {
      partial = true;
      break;
    }
    if (page >= parsed.pages) {
      listingComplete = true;
      break;
    }
    if (page === 100) partial = true;
  }
  if (!listingComplete) partial = true;

  const items = [...links.values()].slice(0, 5_000);
  if (links.size > items.length) partial = true;
  const records: unknown[] = new Array(items.length);
  let detailFailed = false;
  let cursor = 0;
  const detailWorker = async () => {
    while (cursor < items.length) {
      const index = cursor++;
      const link = items[index]!;
      try {
        const html = await fetchAtsHtmlPage(link.url, deps);
        const posting = readJsonLdPostings(html)[0];
        const fallback = posting ? undefined : talentBrewFallback(html, link);
        const title = posting?.title || fallback?.title || link.title;
        const description = posting?.description || fallback?.description || '';
        if (!title) {
          detailFailed = true;
          continue;
        }
        if (!description) detailFailed = true;
        records[index] = {
          externalId: link.id,
          title,
          company: source.name,
          location: posting?.location || fallback?.location || undefined,
          remote: posting?.remote === true || /remote/i.test(posting?.location || fallback?.location || ''),
          description: description || title,
          url: link.url,
          datePosted: posting?.datePosted,
        };
      } catch {
        detailFailed = true;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, items.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, records.filter(Boolean), {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
  return partial || detailFailed ? { vacancies, partial: true } : vacancies;
}

async function fetchLikeitBoard(
  source: VacancySourceConfig,
  board: string,
): Promise<UnifiedVacancy[]> {
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(board)) throw new Error('likeit: invalid tenant slug');
  const target = new URL(source.targetUrl);
  const host = board.toLowerCase() + '.likeit.fi';
  if (
    target.protocol !== 'https:' ||
    target.hostname.toLowerCase() !== host ||
    target.pathname !== '/jsp/duuni/AdvertRss.jsp'
  ) throw new Error('likeit: unexpected RSS URL');
  return fetchTextAtsBoard(source, target.toString(), 'application/rss+xml, application/xml, text/xml');
}

async function fetchTalentLyftBoard(
  source: VacancySourceConfig,
  board: string,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(board)) throw new Error('talentlyft: invalid tenant slug');
  const sitemapUrl = 'https://' + board.toLowerCase() + '.talentlyft.com/sitemap.xml';
  const target = new URL(source.targetUrl);
  if (target.protocol !== 'https:' || target.toString() !== sitemapUrl) {
    throw new Error('talentlyft: unexpected sitemap URL');
  }
  const sitemapBoard: SitemapBoard = {
    id: source.id,
    name: source.name + ' (TalentLyft)',
    company: source.name,
    market: 'Международный',
    sitemapUrl,
    vacancyPattern: /\/jobs\/[^/]+-([A-Za-z0-9]{3,})\/?$/i,
    maxNewPerSync: 100,
    pageDelayMs: 1_000,
    boardOwnsCompany: true,
  };
  const listing = await sitemapFeed(sitemapBoard).list(
    createFeedClient(),
    { observedAt: new Date().toISOString(), sourceName: source.name },
    source.id,
  );
  return { vacancies: [...listing.vacancies], partial: listing.partial };
}

async function fetchSitemapJsonLdBoard(
  source: VacancySourceConfig,
  board: string,
): Promise<UnifiedVacancy[] | SourceReading> {
  const ref = parseAtsBoardSourceId(source.id);
  if (!ref || ref.board !== board) throw new Error('sitemap ATS: source identity mismatch');

  let sitemapUrl = '';
  let vacancyPattern: RegExp;
  let boardOwnsCompany = true;
  if (ref.provider === 'compleo') {
    if (!/^[a-z0-9][a-z0-9-]*$/i.test(board)) throw new Error('compleo: invalid tenant slug');
    sitemapUrl = 'https://jobs.compleo.app/sitemap.xml';
    vacancyPattern = new RegExp('/' + board + '/jobdetail/([A-Za-z0-9]+)/?$', 'i');
    boardOwnsCompany = false;
  } else if (ref.provider === 'epam') {
    if (board.toLowerCase() !== 'careers.epam.com') throw new Error('epam: invalid careers host');
    sitemapUrl = 'https://' + board + '/sitemap.xml.gz';
    vacancyPattern = /\/en\/vacancy\/[^/?#]*-(blt[a-z0-9]+)_en(?:[/?#]|$)/i;
  } else if (ref.provider === 'wpyoast') {
    if (!/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/i.test(board)) throw new Error('wpyoast: invalid careers host');
    sitemapUrl = 'https://' + board + '/sitemap.xml';
    vacancyPattern = /\/job\/(\d+)-/i;
  } else {
    throw new Error('sitemap ATS: provider route missing');
  }

  const target = new URL(source.targetUrl);
  if (target.protocol !== 'https:' || target.toString() !== sitemapUrl) {
    throw new Error('sitemap ATS: unexpected sitemap URL');
  }
  const sitemapBoard: SitemapBoard = {
    id: source.id,
    name: source.name,
    company: source.name,
    market: 'Международный',
    sitemapUrl,
    vacancyPattern,
    maxNewPerSync: 100,
    pageDelayMs: 1_000,
    boardOwnsCompany,
  };
  const listing = await sitemapFeed(sitemapBoard).list(
    createFeedClient(),
    { observedAt: new Date().toISOString(), sourceName: source.name },
    source.id,
  );
  return { vacancies: [...listing.vacancies], partial: listing.partial };
}

function hrofficeDescription(html: string): string {
  const opening = /<div\b(?=[^>]*class=["'][^"']*\bvacancy-main-container\b[^"']*["'])[^>]*>/i.exec(html);
  if (!opening) return '';
  const main = elementInnerHtml(html, 'div', opening);
  if (!main) return '';
  const sectionOpening = /<section\b[^>]*>/i.exec(main.content);
  const section = sectionOpening
    ? elementInnerHtml(main.content, 'section', sectionOpening)?.content ?? main.content
    : main.content;
  const withoutApply = section.replace(/<a\b[^>]*>[\s\S]*?<\/a>/gi, (anchor) =>
    /solliciteren|apply/i.test(anchor) ? '' : anchor,
  );
  return gustoHtmlText(withoutApply);
}

async function fetchHrofficeBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(board)) throw new Error('hroffice: invalid tenant label');
  const target = new URL(source.targetUrl);
  const host = board.toLowerCase() + '.inhroffice.com';
  if (
    target.protocol !== 'https:' ||
    target.hostname.toLowerCase() !== host ||
    target.pathname !== '/api/nl/vacancies'
  ) throw new Error('hroffice: unexpected listing endpoint');

  const listing = await withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) => {
    const response = await fetch(target.toString(), {
      headers: { ...FETCH_HEADERS, Accept: 'application/json' },
      signal,
    });
    if (!response.ok) throw unreachableError(response);
    return JSON.parse(await readAtsBody(response)) as unknown;
  });
  if (!Array.isArray(listing)) throw new Error('hroffice: vacancy list missing');
  const postings = listing.map(objectRecord);
  const items = postings.slice(0, 5_000);
  let partial = postings.length > items.length;
  let detailFailed = false;
  const records: unknown[] = new Array(items.length);
  let cursor = 0;
  const detailWorker = async () => {
    while (cursor < items.length) {
      const index = cursor++;
      const posting = items[index]!;
      const rawId = posting.id ?? posting.ID;
      const id = typeof rawId === 'number' ? String(rawId) : gemText(rawId);
      const title = gemText(posting.title ?? posting.Title);
      if (!/^[1-9][0-9]*$/.test(id) || !title) {
        partial = true;
        continue;
      }
      const url = 'https://' + host + '/nl/job/' + encodeURIComponent(id);
      const city = gemText(posting.city ?? posting.City);
      const country = gemText(posting.country ?? posting.Country);
      const location = [city, country].filter(Boolean).join(', ');
      const datePosted = gemText(posting.publishDate ?? posting.PublishDate);
      const known = deps.getKnownVacancy?.(id);
      if (known?.description) {
        records[index] = {
          externalId: id,
          title: known.title || title,
          company: source.name,
          location: known.location || location,
          description: known.description,
          url,
          datePosted: known.publishedAt || datePosted,
        };
        continue;
      }
      try {
        const html = await fetchAtsHtmlPage(url, deps);
        const description = hrofficeDescription(html);
        if (!description) detailFailed = true;
        records[index] = {
          externalId: id,
          title,
          company: source.name,
          location,
          description: description || title,
          url,
          datePosted,
        };
      } catch {
        detailFailed = true;
        records[index] = {
          externalId: id,
          title,
          company: source.name,
          location,
          description: title,
          url,
          datePosted,
        };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, items.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, records.filter(Boolean), {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
  return partial || detailFailed ? { vacancies, partial: true } : vacancies;
}

let friendworkRequestTail: Promise<void> = Promise.resolve();
async function withFriendworkRequest<T>(request: () => Promise<T>): Promise<T> {
  const previous = friendworkRequestTail;
  let release: () => void = () => {};
  friendworkRequestTail = new Promise<void>((resolve) => { release = resolve; });
  await previous;
  try {
    return await request();
  } finally {
    release();
  }
}

async function fetchFriendworkBoard(
  source: VacancySourceConfig,
  board: string,
): Promise<UnifiedVacancy[]> {
  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(board)) throw new Error('friendwork: invalid tenant token');
  const target = new URL(source.targetUrl);
  if (
    target.protocol !== 'https:' ||
    target.hostname.toLowerCase() !== 'api.friend.work' ||
    target.pathname !== '/Publication/CareerPortal' ||
    target.searchParams.get('token') !== board
  ) throw new Error('friendwork: unexpected career portal endpoint');

  const payload = await withFriendworkRequest(() =>
    withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) => {
      const response = await fetch(target.toString(), {
        headers: { ...FETCH_HEADERS, Accept: 'application/json' },
        signal,
      });
      if (!response.ok) throw unreachableError(response);
      return JSON.parse(await readAtsBody(response)) as unknown;
    }),
  );
  return normalizeJsonSource(source.id, payload, {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
}

async function fetchHurmaBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(board)) throw new Error('hurma: invalid tenant slug');
  const target = new URL(source.targetUrl);
  const host = board.toLowerCase() + '.hurma.work';
  if (
    target.protocol !== 'https:' ||
    target.hostname.toLowerCase() !== host ||
    target.pathname !== '/api/v1/public-vacancies' ||
    target.searchParams.get('per_page') !== '100'
  ) throw new Error('hurma: unexpected listing endpoint');

  const listingItems: Array<{ id: string; url: string; item: Record<string, unknown> }> = [];
  let lastPage: number | undefined;
  let partial = false;
  const maxPages = 50;
  for (let page = 1; page <= maxPages; page++) {
    const pageUrl = new URL(target);
    pageUrl.searchParams.set('page', String(page));
    let payload: Record<string, unknown>;
    try {
      payload = await withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) => {
        const response = await fetch(pageUrl.toString(), {
          headers: { ...FETCH_HEADERS, Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
          signal,
        });
        if (!response.ok) throw unreachableError(response);
        return objectRecord(JSON.parse(await readAtsBody(response)) as unknown);
      });
    } catch (error) {
      if (page === 1) throw error;
      partial = true;
      break;
    }
    const meta = objectRecord(payload.meta);
    const data = payload.data;
    const currentPage = Number(meta.current_page);
    const reportedLastPage = Number(meta.last_page);
    if (!Array.isArray(data) || currentPage !== page || !Number.isInteger(reportedLastPage) || reportedLastPage < 1) {
      if (page === 1) throw new Error('hurma: listing pagination missing');
      partial = true;
      break;
    }
    if (lastPage !== undefined && lastPage !== reportedLastPage) {
      partial = true;
      break;
    }
    lastPage = reportedLastPage;
    for (const raw of data) {
      const item = objectRecord(raw);
      const publicUrl = gemText(item.public_url);
      let url = '';
      let id = '';
      try {
        const candidate = new URL(publicUrl);
        if (candidate.protocol !== 'https:' || candidate.hostname.toLowerCase() !== host) {
          partial = true;
          continue;
        }
        id = /\/public-vacancies\/([0-9]+)\/?$/i.exec(candidate.pathname)?.[1] ?? '';
        url = candidate.toString();
      } catch {
        partial = true;
        continue;
      }
      if (!id || !gemText(item.name)) {
        partial = true;
        continue;
      }
      listingItems.push({ id, url, item });
    }
    if (page >= reportedLastPage) break;
    if (data.length === 0 || page === maxPages) {
      partial = true;
      break;
    }
  }

  let detailFailed = false;
  const records: unknown[] = new Array(listingItems.length);
  let cursor = 0;
  const detailWorker = async () => {
    while (cursor < listingItems.length) {
      const index = cursor++;
      const listed = listingItems[index]!;
      const known = deps.getKnownVacancy?.(listed.id);
      if (known?.description) {
        records[index] = {
          externalId: listed.id,
          title: known.title || gemText(listed.item.name).replace(/^#[0-9]+\\s+/, ''),
          company: source.name,
          location: known.location || gemText(listed.item.residence),
          workTypes: gemText(listed.item.work_types),
          description: known.description,
          url: listed.url,
          datePosted: known.publishedAt,
        };
        continue;
      }
      const detailUrl = 'https://' + host + '/api/v1/public-vacancies/' + encodeURIComponent(listed.id);
      try {
        const response = await withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) => {
          const result = await fetch(detailUrl, {
            headers: { ...FETCH_HEADERS, Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
            signal,
          });
          if (!result.ok) throw unreachableError(result);
          return objectRecord(JSON.parse(await readAtsBody(result)) as unknown);
        });
        const detail = objectRecord(response.data);
        if (!detail.name && !listed.item.name) {
          detailFailed = true;
          continue;
        }
        const description = [
          gemText(detail.description),
          gemText(detail.demand) ? 'Requirements: ' + gemText(detail.demand) : '',
          gemText(detail.responsibility) ? 'Responsibilities: ' + gemText(detail.responsibility) : '',
          gemText(detail.working_conditions) ? 'Working conditions: ' + gemText(detail.working_conditions) : '',
          gemText(detail.addition),
        ].filter(Boolean).join('\\n\\n');
        records[index] = {
          externalId: listed.id,
          title: gemText(detail.name || listed.item.name).replace(/^#[0-9]+\\s+/, ''),
          company: source.name,
          location: gemText(detail.residence || listed.item.residence),
          workTypes: gemText(detail.work_types || listed.item.work_types),
          description: description || gemText(detail.name || listed.item.name),
          url: listed.url,
        };
        if (!description) detailFailed = true;
      } catch {
        detailFailed = true;
        records[index] = {
          externalId: listed.id,
          title: gemText(listed.item.name).replace(/^#[0-9]+\\s+/, ''),
          company: source.name,
          location: gemText(listed.item.residence),
          workTypes: gemText(listed.item.work_types),
          description: gemText(listed.item.name),
          url: listed.url,
        };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, listingItems.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, records.filter(Boolean), {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
  return partial || detailFailed ? { vacancies, partial: true } : vacancies;
}

async function fetchKenjoBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(board)) throw new Error('kenjo: invalid tenant slug');
  const host = board.toLowerCase() + '.kenjo.io';
  const target = new URL(source.targetUrl);
  const expectedPath = '/api/controller/career-site/public/' + board.toLowerCase() + '/positions';
  if (target.protocol !== 'https:' || target.hostname.toLowerCase() !== host || target.pathname !== expectedPath) {
    throw new Error('kenjo: unexpected positions endpoint');
  }
  const listing = await withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) => {
    const response = await fetch(target.toString(), {
      headers: { ...FETCH_HEADERS, Accept: 'application/json' },
      signal,
    });
    if (!response.ok) throw unreachableError(response);
    return objectRecord(JSON.parse(await readAtsBody(response)) as unknown);
  });
  if (!Array.isArray(listing.activePositions)) throw new Error('kenjo: active positions missing');
  const positions = listing.activePositions.map(objectRecord).slice(0, 5_000);
  let partial = listing.activePositions.length > positions.length;
  let detailFailed = false;
  const records: unknown[] = new Array(positions.length);
  let cursor = 0;
  const detailWorker = async () => {
    while (cursor < positions.length) {
      const index = cursor++;
      const position = positions[index]!;
      const id = gemText(position._id);
      const customUrl = gemText(position.customUrl);
      if (!id || !customUrl) {
        partial = true;
        continue;
      }
      const pageUrl = 'https://' + host + '/' + encodeURIComponent(customUrl);
      const known = deps.getKnownVacancy?.(id);
      if (known?.description) {
        records[index] = {
          externalId: id,
          title: known.title || gemText(position.jobTitle),
          company: known.company || source.name,
          location: known.location || gemText(position.officeName),
          employmentType: gemText(position.positionType),
          description: known.description,
          url: pageUrl,
          datePosted: known.publishedAt,
        };
        continue;
      }
      const detailUrl = target.toString() + '/' + encodeURIComponent(customUrl);
      try {
        const detail = await withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) => {
          const response = await fetch(detailUrl, {
            headers: { ...FETCH_HEADERS, Accept: 'application/json' },
            signal,
          });
          if (!response.ok) throw unreachableError(response);
          return objectRecord(JSON.parse(await readAtsBody(response)) as unknown);
        });
        if (gemText(detail._id) !== id) {
          detailFailed = true;
          continue;
        }
        const address = objectRecord(detail.officeAddress);
        const description = gemText(objectRecord(detail.jobDescription).html);
        records[index] = {
          externalId: id,
          title: gemText(detail.jobTitle || position.jobTitle),
          company: gemText(detail.companyName || position.companyName) || source.name,
          location: gemText(address.city) || gemText(detail.officeName) || gemText(position.officeName),
          employmentType: gemText(detail.positionType || position.positionType),
          description: description || gemText(detail.jobTitle || position.jobTitle),
          url: pageUrl,
          datePosted: gemText(detail.datePosted),
        };
        if (!description) detailFailed = true;
      } catch {
        detailFailed = true;
        records[index] = {
          externalId: id,
          title: gemText(position.jobTitle),
          company: gemText(position.companyName) || source.name,
          location: gemText(position.officeName),
          employmentType: gemText(position.positionType),
          description: gemText(position.jobTitle),
          url: pageUrl,
        };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, positions.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, records.filter(Boolean), {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
  return partial || detailFailed ? { vacancies, partial: true } : vacancies;
}

async function fetchPolymerBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(board)) throw new Error('polymer: invalid organization slug');
  const target = new URL(source.targetUrl);
  const expectedPath = '/v1/hire/organizations/' + encodeURIComponent(board) + '/jobs';
  if (
    target.protocol !== 'https:' ||
    target.hostname.toLowerCase() !== 'api.polymer.co' ||
    target.pathname !== expectedPath
  ) throw new Error('polymer: unexpected listing endpoint');

  const postings: Record<string, unknown>[] = [];
  const seen = new Set<string>();
  let declaredCount: number | undefined;
  let declaredPages: number | undefined;
  let partial = false;
  const maxPages = 50;
  for (let page = 1; page <= maxPages; page++) {
    const pageUrl = new URL(target);
    pageUrl.searchParams.set('page', String(page));
    let payload: Record<string, unknown>;
    try {
      payload = await withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) => {
        const response = await fetch(pageUrl.toString(), {
          headers: { ...FETCH_HEADERS, Accept: 'application/json' },
          signal,
        });
        if (!response.ok) throw unreachableError(response);
        return objectRecord(JSON.parse(await readAtsBody(response)) as unknown);
      });
    } catch (error) {
      if (page === 1) throw error;
      partial = true;
      break;
    }
    const items = payload.items;
    const meta = objectRecord(payload.meta);
    const count = Number(meta.count);
    const pages = Number(meta.total);
    if (!Array.isArray(items) || !Number.isInteger(count) || count < 0 ||
        !Number.isInteger(pages) || pages < 1) {
      if (page === 1) throw new Error('polymer: listing metadata missing');
      partial = true;
      break;
    }
    if (declaredCount === undefined) {
      declaredCount = count;
      declaredPages = pages;
    } else if (declaredCount !== count || declaredPages !== pages) {
      partial = true;
      break;
    }
    for (const raw of items) {
      const posting = objectRecord(raw);
      const idValue = posting.id;
      const id = typeof idValue === 'number' ? String(idValue) : gemText(idValue);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      postings.push(posting);
    }
    if (meta.is_last === true || page >= pages) break;
    if (items.length === 0 || page === maxPages) partial = true;
  }
  if (declaredCount === undefined) throw new Error('polymer: listing total missing');
  if (postings.length < declaredCount) partial = true;

  let detailFailed = false;
  const records: unknown[] = new Array(postings.length);
  let cursor = 0;
  const detailWorker = async () => {
    while (cursor < postings.length) {
      const index = cursor++;
      const posting = postings[index]!;
      const idValue = posting.id;
      const id = typeof idValue === 'number' ? String(idValue) : gemText(idValue);
      const title = gemText(posting.title);
      if (!id || !title) {
        partial = true;
        continue;
      }
      const url = 'https://jobs.polymer.co/' + encodeURIComponent(board) + '/' + encodeURIComponent(id);
      const known = deps.getKnownVacancy?.(id);
      if (known?.description) {
        records[index] = {
          externalId: id,
          title: known.title || title,
          company: known.company || gemText(posting.organization_name) || source.name,
          location: known.location || [gemText(posting.city), gemText(posting.state_region), gemText(posting.country)].filter(Boolean).join(', '),
          remote: known.isRemote === true,
          description: known.description,
          url,
          datePosted: known.publishedAt || gemText(posting.published_at),
          employmentType: known.employmentType,
        };
        continue;
      }
      try {
        const detail = await withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) => {
          const response = await fetch(
            'https://api.polymer.co/v1/hire/organizations/' + encodeURIComponent(board) +
              '/jobs/' + encodeURIComponent(id),
            { headers: { ...FETCH_HEADERS, Accept: 'application/json' }, signal },
          );
          if (!response.ok) throw unreachableError(response);
          return objectRecord(JSON.parse(await readAtsBody(response)) as unknown);
        });
        const description = gemText(detail.description);
        if (!description) detailFailed = true;
        const remoteness = gemText(posting.remoteness_pretty);
        const remote = /remote/i.test(remoteness) && !/remote friendly/i.test(remoteness);
        const kind = gemText(detail.kind).toLowerCase();
        const employmentType =
          /full[ -]?time/.test(kind) ? 'full_time'
            : /part[ -]?time/.test(kind) ? 'part_time'
              : /intern/.test(kind) ? 'internship'
                : /contract|temporary|freelance/.test(kind) ? 'contract'
                  : undefined;
        records[index] = {
          externalId: id,
          title,
          company: gemText(posting.organization_name) || source.name,
          location: [gemText(posting.city), gemText(posting.state_region), gemText(posting.country)].filter(Boolean).join(', '),
          remote,
          description: description || title,
          url,
          datePosted: gemText(posting.published_at),
          employmentType,
        };
      } catch {
        detailFailed = true;
        records[index] = {
          externalId: id,
          title,
          company: gemText(posting.organization_name) || source.name,
          location: [gemText(posting.city), gemText(posting.state_region), gemText(posting.country)].filter(Boolean).join(', '),
          description: title,
          url,
          datePosted: gemText(posting.published_at),
        };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, postings.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, records.filter(Boolean), {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
  return partial || detailFailed ? { vacancies, partial: true } : vacancies;
}

let recruitifyRequestTail: Promise<void> = Promise.resolve();
let recruitifyNextAt = 0;
async function paceRecruitifyRequest(deps: MultiSourceFetcherDeps): Promise<void> {
  const next = recruitifyRequestTail.then(async () => {
    const wait = Math.max(0, recruitifyNextAt - Date.now());
    if (wait > 0) await (deps.sleep ?? defaultSleep)(wait);
    recruitifyNextAt = Date.now() + 500;
  });
  recruitifyRequestTail = next.catch(() => {});
  await next;
}

async function fetchRecruitifyBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(board)) throw new Error('recruitify: invalid portal slug');
  const target = new URL(source.targetUrl);
  if (
    target.protocol !== 'https:' ||
    target.hostname.toLowerCase() !== 'api.recruitify.ai' ||
    target.pathname !== '/apply/project'
  ) throw new Error('recruitify: unexpected project endpoint');
  const origin = 'https://' + board.toLowerCase() + '.recruitify.ai';
  const headers = { ...FETCH_HEADERS, Accept: 'application/json', Origin: origin, Referer: origin + '/' };
  const getJson = async (url: string): Promise<unknown> => {
    await paceRecruitifyRequest(deps);
    return withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) => {
      const response = await fetch(url, { headers, signal });
      if (!response.ok) throw unreachableError(response);
      return JSON.parse(await readAtsBody(response)) as unknown;
    });
  };

  const postings: Record<string, unknown>[] = [];
  const seen = new Set<string>();
  let partial = false;
  let ended = false;
  for (let page = 1; page <= 200; page++) {
    const pageUrl = new URL(target);
    pageUrl.searchParams.set('page', String(page));
    let payload: unknown;
    try {
      payload = await getJson(pageUrl.toString());
    } catch (error) {
      if (page === 1) throw error;
      throw new Error('recruitify: listing page ' + page + ' failed after partial enumeration');
    }
    if (!Array.isArray(payload)) throw new Error('recruitify: project page is not an array');
    if (payload.length === 0) {
      ended = true;
      break;
    }
    let added = 0;
    for (const raw of payload) {
      const posting = objectRecord(raw);
      const id = gemText(posting.guid);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      postings.push(posting);
      added += 1;
    }
    if (added === 0) throw new Error('recruitify: page repeated previously listed postings');
    if (page === 200) partial = true;
  }
  if (!ended) partial = true;

  let detailFailed = false;
  const records: unknown[] = new Array(postings.length);
  let cursor = 0;
  const detailWorker = async () => {
    while (cursor < postings.length) {
      const index = cursor++;
      const posting = postings[index]!;
      const id = gemText(posting.guid);
      const name = gemText(posting.name);
      if (!id || !name) {
        partial = true;
        continue;
      }
      const url = 'https://' + board.toLowerCase() + '.recruitify.ai/job/' + encodeURIComponent(id);
      const known = deps.getKnownVacancy?.(id);
      if (known?.description) {
        records[index] = {
          externalId: id,
          title: known.title || name,
          company: source.name,
          location: known.location,
          remote: known.isRemote === true,
          description: known.description,
          url,
          datePosted: known.publishedAt || gemText(posting.published),
          employmentType: known.employmentType,
        };
        continue;
      }
      try {
        const detail = objectRecord(await getJson(
          'https://api.recruitify.ai/apply/project/' + encodeURIComponent(id),
        ));
        if (gemText(detail.guid).toLowerCase() !== id.toLowerCase()) {
          detailFailed = true;
          continue;
        }
        const places = Array.isArray(posting.location)
          ? posting.location.map((value) => gemText(objectRecord(value).name)).filter(Boolean)
          : [];
        const description = gemText(detail.description) || gemText(posting.description);
        if (!description) detailFailed = true;
        records[index] = {
          externalId: id,
          title: gemText(detail.name) || name,
          company: source.name,
          location: places.join('; '),
          remote: (detail.isRemote === true || posting.isRemote === true) && places.length === 0,
          description: description || name,
          url,
          datePosted: gemText(posting.published) || gemText(detail.published),
        };
      } catch {
        detailFailed = true;
        records[index] = {
          externalId: id,
          title: name,
          company: source.name,
          description: gemText(posting.description) || name,
          url,
          datePosted: gemText(posting.published),
        };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, postings.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, records.filter(Boolean), {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
  return partial || detailFailed ? { vacancies, partial: true } : vacancies;
}

async function fetchWerecruitBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  const [locale = '', tenant = ''] = board.split('/');
  if (!/^[a-z]{2}$/i.test(locale) || !/^[a-z0-9][a-z0-9-]*$/i.test(tenant)) {
    throw new Error('werecruit: board must be locale/tenant');
  }
  const listingUrl = 'https://careers.werecruit.io/' + encodeURIComponent(locale) + '/' + encodeURIComponent(tenant);
  const target = new URL(source.targetUrl);
  if (target.protocol !== 'https:' || target.toString() !== listingUrl) {
    throw new Error('werecruit: unexpected listing URL');
  }
  const html = await fetchAtsHtmlPage(listingUrl, deps);
  const marker = /window\.allOffers\s*=\s*/.exec(html);
  if (!marker) return [];
  const after = html.slice(marker.index + marker[0].length);
  const opening = after.indexOf('[');
  if (opening < 0) throw new Error('werecruit: offers array missing');
  let depth = 0;
  let inString = false;
  let escaped = false;
  let end = -1;
  for (let i = opening; i < after.length; i++) {
    const ch = after[i]!;
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '[') depth += 1;
    else if (ch === ']') {
      depth -= 1;
      if (depth === 0) {
        end = i + 1;
        break;
      }
    }
  }
  if (end < 0) throw new Error('werecruit: offers array is incomplete');
  const rawOffers = JSON.parse(after.slice(opening, end)) as unknown;
  if (!Array.isArray(rawOffers)) throw new Error('werecruit: offers listing is not an array');
  const offers = rawOffers.map(objectRecord).slice(0, 5_000);
  let partial = rawOffers.length > offers.length;
  let detailFailed = false;
  const records: unknown[] = new Array(offers.length);
  let cursor = 0;
  const detailWorker = async () => {
    while (cursor < offers.length) {
      const index = cursor++;
      const offer = offers[index]!;
      const id = gemText(offer.Id);
      const title = gemText(offer.TitleTranslated);
      let url = '';
      try {
        const candidate = new URL(gemText(offer.Url), listingUrl);
        if (
          candidate.protocol === 'https:' &&
          candidate.hostname.toLowerCase() === 'careers.werecruit.io' &&
          candidate.pathname.startsWith('/' + locale.toLowerCase() + '/' + tenant.toLowerCase() + '/')
        ) url = candidate.toString();
      } catch {
        // Invalid links are excluded instead of creating jobs outside the tenant board.
      }
      if (!id || !title || !url) {
        partial = true;
        continue;
      }
      const city = gemText(offer.Address_City);
      const region = gemText(offer.Address_Region);
      const country = gemText(offer.Address_State);
      const location = [city, region, country].filter(Boolean).join(', ');
      const known = deps.getKnownVacancy?.(id);
      if (known?.description) {
        records[index] = {
          externalId: id,
          title: known.title || title,
          company: source.name,
          location: known.location || location,
          description: known.description,
          url,
          employmentType: gemText(offer.TimeTranslated),
          datePosted: known.publishedAt || gemText(offer.PublicationStartDate),
        };
        continue;
      }
      try {
        const detailHtml = await fetchAtsHtmlPage(url, deps);
        const openingTag = /<div\b(?=[^>]*class=["'][^"']*\bdescription\b[^"']*["'])[^>]*>/i.exec(detailHtml);
        const inner = openingTag ? elementInnerHtml(detailHtml, 'div', openingTag)?.content ?? '' : '';
        const description = gustoHtmlText(inner);
        if (!description) detailFailed = true;
        records[index] = {
          externalId: id,
          title,
          company: source.name,
          location,
          description: description || title,
          url,
          employmentType: gemText(offer.TimeTranslated),
          datePosted: gemText(offer.PublicationStartDate),
        };
      } catch {
        detailFailed = true;
        records[index] = {
          externalId: id,
          title,
          company: source.name,
          location,
          description: title,
          url,
          employmentType: gemText(offer.TimeTranslated),
          datePosted: gemText(offer.PublicationStartDate),
        };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, offers.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, records.filter(Boolean), {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
  return partial || detailFailed ? { vacancies, partial: true } : vacancies;
}

async function fetchSeniorBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(board)) throw new Error('senior: invalid tenant subdomain');
  const base = 'https://platform.senior.com.br/t/senior.com.br/bridge/1.0/anonymous/rest/hcm/careersmanagercandidate';
  const target = new URL(source.targetUrl);
  if (
    target.protocol !== 'https:' ||
    target.hostname.toLowerCase() !== 'platform.senior.com.br' ||
    target.pathname !== '/t/senior.com.br/bridge/1.0/anonymous/rest/hcm/careersmanagercandidate/queries/searchVacancies'
  ) throw new Error('senior: unexpected vacancies endpoint');
  const postJson = async (url: string, body: unknown): Promise<Record<string, unknown>> =>
    withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) => {
      const response = await fetch(url, {
        method: 'POST',
        headers: { ...FETCH_HEADERS, Accept: 'application/json', 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal,
      });
      if (!response.ok) throw unreachableError(response);
      return objectRecord(JSON.parse(await readAtsBody(response)) as unknown);
    });

  const profile = await postJson(base + '/actions/getProfileIdBySubdomain', { subdomain: board });
  const profileId = gemText(profile.profileId);
  if (!profileId) throw new Error('senior: tenant profile id missing');
  const postings: Record<string, unknown>[] = [];
  let totalPages: number | undefined;
  let partial = false;
  const maxPages = 100;
  for (let page = 0; page < maxPages; page++) {
    let payload: Record<string, unknown>;
    try {
      payload = await postJson(target.toString(), {
        page,
        size: 50,
        filter: '',
        match: { companies: [{ id: profileId }], localizations: [] },
      });
    } catch (error) {
      if (page === 0) throw error;
      partial = true;
      break;
    }
    const pages = Number(payload.totalPages);
    if (!Array.isArray(payload.contents) || !Number.isInteger(pages) || pages < 0) {
      if (page === 0) throw new Error('senior: search pagination missing');
      partial = true;
      break;
    }
    if (totalPages !== undefined && totalPages !== pages) {
      partial = true;
      break;
    }
    totalPages = pages;
    postings.push(...payload.contents.map(objectRecord));
    if (page + 1 >= pages) break;
    if (payload.contents.length === 0 || page === maxPages - 1) {
      partial = true;
      break;
    }
  }

  let detailFailed = false;
  const records: unknown[] = new Array(postings.length);
  let cursor = 0;
  const detailWorker = async () => {
    while (cursor < postings.length) {
      const index = cursor++;
      const content = postings[index]!;
      const vacancy = objectRecord(content.vacancy);
      const id = gemText(vacancy.id);
      const title = gemText(vacancy.title);
      if (!id || !title) {
        partial = true;
        continue;
      }
      const localization = objectRecord(vacancy.localization);
      const location = [
        gemText(localization.city),
        gemText(localization.province),
        gemText(localization.country),
      ].filter(Boolean).join(', ');
      const jobModels = Array.isArray(vacancy.jobModel) ? vacancy.jobModel.map(gemText) : [];
      const workMode = jobModels.some((item) => item.toUpperCase() === 'REMOTE') ? 'remote'
        : jobModels.some((item) => item.toUpperCase() === 'HYBRID') ? 'hybrid'
          : jobModels.some((item) => item.toUpperCase() === 'IN_PERSON') ? 'onsite'
            : '';
      const publicUrl = 'https://' + board + '.portaldetalentos.senior.com.br/vacancy/' + encodeURIComponent(id);
      const known = deps.getKnownVacancy?.(id);
      if (known?.description) {
        records[index] = {
          externalId: id,
          title: known.title || title,
          company: source.name,
          location: known.location || location,
          remote: known.isRemote === true,
          workMode: known.remoteScope || workMode,
          description: known.description,
          url: publicUrl,
          datePosted: known.publishedAt || gemText(objectRecord(vacancy.publication).startDate),
        };
        continue;
      }
      try {
        const detail = await postJson(base + '/queries/findVacancyById', { id });
        const description = gemText(objectRecord(objectRecord(detail.vacancy).about).description);
        if (!description) detailFailed = true;
        records[index] = {
          externalId: id,
          title,
          company: source.name,
          location,
          remote: workMode === 'remote',
          workMode,
          description: description || title,
          url: publicUrl,
          datePosted: gemText(objectRecord(vacancy.publication).startDate),
        };
      } catch {
        detailFailed = true;
        records[index] = {
          externalId: id,
          title,
          company: source.name,
          location,
          remote: workMode === 'remote',
          workMode,
          description: title,
          url: publicUrl,
          datePosted: gemText(objectRecord(vacancy.publication).startDate),
        };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, postings.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, records.filter(Boolean), {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
  return partial || detailFailed ? { vacancies, partial: true } : vacancies;
}

let loxoRequestTail: Promise<void> = Promise.resolve();
let loxoNextAt = 0;
async function paceLoxoRequest(deps: MultiSourceFetcherDeps): Promise<void> {
  const next = loxoRequestTail.then(async () => {
    const wait = Math.max(0, loxoNextAt - Date.now());
    if (wait > 0) await (deps.sleep ?? defaultSleep)(wait);
    loxoNextAt = Date.now() + 350;
  });
  loxoRequestTail = next.catch(() => {});
  await next;
}

function loxoMetaValue(html: string, property: 'og:title' | 'og:description'): string {
  const first = property === 'og:title'
    ? /<meta\b(?=[^>]*\bproperty=["']og:title["'])(?=[^>]*\bcontent=["']([^"']*)["'])[^>]*>/i.exec(html)?.[1]
    : /<meta\b(?=[^>]*\bproperty=["']og:description["'])(?=[^>]*\bcontent=["']([^"']*)["'])[^>]*>/i.exec(html)?.[1];
  if (first) return gustoHtmlText(first);
  const second = property === 'og:title'
    ? /<meta\b(?=[^>]*\bcontent=["']([^"']*)["'])(?=[^>]*\bproperty=["']og:title["'])[^>]*>/i.exec(html)?.[1]
    : /<meta\b(?=[^>]*\bcontent=["']([^"']*)["'])(?=[^>]*\bproperty=["']og:description["'])[^>]*>/i.exec(html)?.[1];
  return second ? gustoHtmlText(second) : '';
}

async function fetchLoxoBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  const [host = '', tenant = ''] = board.split('/');
  if (!/^(?:[a-z0-9-]+\.)*app\.loxo\.co$/i.test(host) || !/^[a-z0-9][a-z0-9-]*$/i.test(tenant)) {
    throw new Error('loxo: board must be host/tenant');
  }
  const listingUrl = 'https://' + host + '/' + encodeURIComponent(tenant);
  const target = new URL(source.targetUrl);
  if (target.protocol !== 'https:' || target.toString() !== listingUrl) {
    throw new Error('loxo: unexpected listing URL');
  }
  const getHtml = async (url: string): Promise<string> => {
    await paceLoxoRequest(deps);
    return withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) => {
      const response = await fetch(url, {
        headers: { ...FETCH_HEADERS, Accept: 'text/html,application/xhtml+xml' },
        signal,
      });
      if (!response.ok) throw unreachableError(response);
      return response.text();
    });
  };
  const html = await getHtml(listingUrl);
  const links = new Map<string, string>();
  for (const match of html.matchAll(/<a\b[^>]*\bhref=["']([^"']*\/job\/[A-Za-z0-9=_%-]+(?:[?#][^"']*)?)["'][^>]*>/gi)) {
    try {
      const url = new URL(match[1]!.replace(/&amp;/gi, '&'), listingUrl);
      if (url.protocol !== 'https:' || url.hostname.toLowerCase() !== host.toLowerCase()) continue;
      const encoded = /\/job\/([A-Za-z0-9=_%-]+)(?:[/?#]|$)/i.exec(url.pathname)?.[1] ?? '';
      if (!encoded) continue;
      const id = decodeURIComponent(encoded);
      if (!links.has(id)) links.set(id, url.toString());
    } catch {
      continue;
    }
  }
  const allLinks = [...links.entries()].slice(0, 5_000);
  const partial = links.size > allLinks.length;
  let detailFailed = false;
  const records: unknown[] = new Array(allLinks.length);
  let cursor = 0;
  const detailWorker = async () => {
    while (cursor < allLinks.length) {
      const index = cursor++;
      const [id, url] = allLinks[index]!;
      try {
        const detail = await getHtml(url);
        const title = loxoMetaValue(detail, 'og:title') ||
          gustoHtmlText(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i.exec(detail)?.[1] ?? '');
        let description = '';
        for (const match of detail.matchAll(/<script\b[^>]*\btype=["']application\/json["'][^>]*>([\s\S]*?)<\/script\s*>/gi)) {
          try {
            const payload = objectRecord(JSON.parse(match[1] ?? '') as unknown);
            description = gemText(payload.description);
            if (description) break;
          } catch {
            continue;
          }
        }
        const metaDescription = loxoMetaValue(detail, 'og:description');
        const loc = /Location:\s*([\s\S]*?)(?:\s+Salary:|$)/i.exec(metaDescription)?.[1] ?? '';
        if (!title) {
          detailFailed = true;
          continue;
        }
        if (!description) detailFailed = true;
        records[index] = {
          externalId: id,
          title,
          company: source.name,
          location: gustoHtmlText(loc) || undefined,
          description: description || title,
          url,
        };
      } catch {
        detailFailed = true;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, allLinks.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, records.filter(Boolean), {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
  return partial || detailFailed ? { vacancies, partial: true } : vacancies;
}

async function fetchHcshiringBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(board)) throw new Error('hcshiring: invalid tenant slug');
  const host = board.toLowerCase() + '.hcshiring.com';
  const target = new URL(source.targetUrl);
  if (
    target.protocol !== 'https:' ||
    target.hostname.toLowerCase() !== host ||
    target.pathname !== '/api/jobs'
  ) throw new Error('hcshiring: unexpected listing endpoint');

  const listingRows: Record<string, unknown>[] = [];
  const seen = new Set<string>();
  let totalJobs: number | undefined;
  let totalPages: number | undefined;
  let partial = false;
  const maxPages = 500;
  for (let page = 1; page <= maxPages; page++) {
    const pageUrl = new URL(target);
    pageUrl.searchParams.set('page', String(page));
    let payload: Record<string, unknown>;
    try {
      payload = await withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) => {
        const response = await fetch(pageUrl.toString(), {
          headers: { ...FETCH_HEADERS, Accept: 'application/json' },
          signal,
        });
        if (!response.ok) throw unreachableError(response);
        return objectRecord(JSON.parse(await readAtsBody(response)) as unknown);
      });
    } catch (error) {
      if (page === 1) throw error;
      partial = true;
      break;
    }
    const meta = objectRecord(payload.meta);
    const jobs = payload.jobs;
    const declaredJobs = Number(meta.totalJobs);
    const pages = Number(meta.totalPages);
    if (!Array.isArray(jobs) || !Number.isInteger(declaredJobs) || declaredJobs < 0 ||
        !Number.isInteger(pages) || pages < 1) {
      if (page === 1) throw new Error('hcshiring: listing metadata missing');
      partial = true;
      break;
    }
    if (totalJobs !== undefined && (totalJobs !== declaredJobs || totalPages !== pages)) {
      partial = true;
      break;
    }
    totalJobs = declaredJobs;
    totalPages = pages;
    for (const raw of jobs) {
      const row = objectRecord(raw);
      const id = gemText(row.id);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      if (row.isInternalOnly !== true) listingRows.push(row);
    }
    if (page >= pages) break;
    if (jobs.length === 0 || page === maxPages) {
      partial = true;
      break;
    }
  }
  if (totalJobs === undefined) throw new Error('hcshiring: listing total missing');
  if (seen.size !== totalJobs) partial = true;

  let detailFailed = false;
  const records: unknown[] = new Array(listingRows.length);
  let cursor = 0;
  const detailWorker = async () => {
    while (cursor < listingRows.length) {
      const index = cursor++;
      const row = listingRows[index]!;
      const id = gemText(row.id);
      const title = gemText(row.title);
      if (!id || !title) {
        partial = true;
        continue;
      }
      const url = 'https://' + host + '/jobs/' + encodeURIComponent(id);
      const city = gemText(row.city);
      const state = [gemText(row.state), gemText(row.zip)].filter(Boolean).join(' ');
      const location = [city, state].filter(Boolean).join(', ');
      const known = deps.getKnownVacancy?.(id);
      if (known?.description) {
        records[index] = {
          externalId: id,
          title: known.title || title,
          company: source.name,
          location: known.location || location,
          description: known.description,
          url,
          datePosted: known.publishedAt || gemText(row.lastOpening),
          isRemote: known.isRemote === true,
        };
        continue;
      }
      try {
        const response = await withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) => {
          const detailResponse = await fetch(
            'https://' + host + '/api/jobDescriptions?id=' + encodeURIComponent(id),
            { headers: { ...FETCH_HEADERS, Accept: 'application/json' }, signal },
          );
          if (!detailResponse.ok) throw unreachableError(detailResponse);
          return objectRecord(JSON.parse(await readAtsBody(detailResponse)) as unknown);
        });
        const description = gemText(objectRecord(response.jobDescriptions).description);
        if (!description) detailFailed = true;
        records[index] = {
          externalId: id,
          title,
          company: source.name,
          location,
          description: description || title,
          url,
          datePosted: gemText(row.lastOpening),
          isRemote: /remote/i.test(location),
        };
      } catch {
        detailFailed = true;
        records[index] = {
          externalId: id,
          title,
          company: source.name,
          location,
          description: title,
          url,
          datePosted: gemText(row.lastOpening),
          isRemote: /remote/i.test(location),
        };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, listingRows.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, records.filter(Boolean), {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
  return partial || detailFailed ? { vacancies, partial: true } : vacancies;
}

async function fetchMeincheckinBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9][a-z0-9_-]*$/i.test(board)) throw new Error('meincheckin: invalid tenant slug');
  const target = new URL(source.targetUrl);
  const expected = 'https://www.mein-check-in.de/' + encodeURIComponent(board);
  if (target.protocol !== 'https:' || target.toString() !== expected) {
    throw new Error('meincheckin: unexpected start URL');
  }
  const hosts = ['www.mein-check-in.de', 'vr.mein-check-in.de'];
  let listingHtml = '';
  let listingHost = '';
  for (const host of hosts) {
    const url = 'https://' + host + '/' + encodeURIComponent(board);
    const response = await withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) =>
      fetch(url, { headers: { ...FETCH_HEADERS, Accept: 'text/html,application/xhtml+xml' }, signal }),
    );
    if (response.status === 404) continue;
    if (!response.ok) throw unreachableError(response);
    const finalUrl = new URL(response.url || url);
    if (!['www.mein-check-in.de', 'vr.mein-check-in.de'].includes(finalUrl.hostname.toLowerCase()) ||
        finalUrl.pathname.replace(/\/+$/, '').toLowerCase() !== '/' + board.toLowerCase()) {
      throw new Error('meincheckin: start page resolved outside the tenant');
    }
    listingHtml = await readAtsBody(response);
    listingHost = finalUrl.hostname;
    break;
  }
  if (!listingHost) throw new Error('meincheckin: tenant not found on public start hosts');

  const items = new Map<string, { id: string; title: string; url: string }>();
  for (const match of listingHtml.matchAll(/<a\b[^>]*>[\s\S]*?<\/a>/gi)) {
    const anchor = match[0] ?? '';
    if (!/\bclass=["'][^"']*\bmainmenu_position_link\b[^"']*["']/i.test(anchor)) continue;
    const href = /href=["']([^"']+)["']/i.exec(anchor)?.[1]?.trim() ?? '';
    const id = new RegExp('^/' + board.toLowerCase() + '/position-([0-9]+)$', 'i').exec(href)?.[1];
    const title = gustoHtmlText(anchor.replace(/<[^>]*>/g, ' '));
    if (!id || !title || /initiativbewerbung/i.test(title) || items.has(id)) continue;
    items.set(id, {
      id,
      title,
      url: 'https://' + listingHost + '/' + board + '/position-' + id,
    });
  }
  const allItems = [...items.values()].slice(0, 5_000);
  const partial = items.size > allItems.length;
  let detailFailed = false;
  const records: unknown[] = new Array(allItems.length);
  let cursor = 0;
  const detailWorker = async () => {
    while (cursor < allItems.length) {
      const index = cursor++;
      const item = allItems[index]!;
      const externalId = board + '/' + item.id;
      const known = deps.getKnownVacancy?.(externalId);
      if (known?.description) {
        records[index] = {
          externalId,
          title: known.title || item.title,
          company: known.company || source.name,
          location: known.location,
          description: known.description,
          url: item.url,
          datePosted: known.publishedAt,
          isRemote: known.isRemote === true,
        };
        continue;
      }
      try {
        const html = await withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) => {
          const response = await fetch(item.url, {
            headers: { ...FETCH_HEADERS, Accept: 'text/html,application/xhtml+xml' },
            signal,
          });
          if (!response.ok) throw unreachableError(response);
          return response.text();
        });
        const posting = readJobPostingMicrodata(html)[0];
        if (!posting?.description) detailFailed = true;
        records[index] = {
          externalId,
          title: posting?.title || item.title,
          company: posting?.company || source.name,
          location: posting?.location,
          description: posting?.description || posting?.title || item.title,
          url: item.url,
          datePosted: posting?.datePosted,
          isRemote: posting?.remote === true,
        };
      } catch {
        detailFailed = true;
        records[index] = {
          externalId,
          title: item.title,
          company: source.name,
          description: item.title,
          url: item.url,
        };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, allItems.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, records.filter(Boolean), {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
  return partial || detailFailed ? { vacancies, partial: true } : vacancies;
}

function umantisDescription(html: string): string {
  const pageBody = /<body\b[^>]*>([\s\S]*?)<\/body\s*>/i.exec(html)?.[1] ?? html;
  const content = pageBody
    .replace(/<(script|style|noscript|header|nav|form)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<(img|link)\b[^>]*\/?>/gi, ' ');
  return gustoHtmlText(content);
}

async function fetchUmantisBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(board) || /[/?#\s]/.test(board)) {
    throw new Error('umantis: invalid careers host');
  }
  const startUrl = 'https://' + board + '/Jobs/All';
  const target = new URL(source.targetUrl);
  if (target.protocol !== 'https:' || target.toString() !== startUrl) {
    throw new Error('umantis: unexpected listing URL');
  }
  const links = new Map<string, { id: string; url: string; title: string; location: string }>();
  let next = startUrl;
  let partial = false;
  const maxPages = 200;
  for (let page = 1; next && page <= maxPages; page++) {
    let html: string;
    try {
      html = await fetchAtsHtmlPage(next, deps);
    } catch (error) {
      if (page === 1) throw error;
      partial = true;
      break;
    }
    const before = links.size;
    for (const match of html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
      try {
        const url = new URL(match[1]!.replace(/&amp;/gi, '&'), next);
        if (url.protocol !== 'https:' || url.hostname.toLowerCase() !== board.toLowerCase()) continue;
        const id = /^\/Vacancies\/([0-9]+)\/Description\/[0-9]+/i.exec(url.pathname)?.[1];
        const title = gustoHtmlText(match[2] ?? '');
        if (!id || !title || links.has(id)) continue;
        url.search = '';
        url.hash = '';
        links.set(id, { id, url: url.toString(), title, location: '' });
      } catch {
        continue;
      }
    }
    if (links.size === before && page > 1) {
      partial = true;
      break;
    }
    const href = /data-pagination-next-href=["']([^"']+)["']/i.exec(html)?.[1] ?? '';
    if (!href) {
      next = '';
      break;
    }
    const nextUrl = new URL(href.replace(/&amp;/gi, '&'), next);
    if (nextUrl.protocol !== 'https:' || nextUrl.hostname.toLowerCase() !== board.toLowerCase()) {
      throw new Error('umantis: pagination escaped the careers host');
    }
    next = nextUrl.toString();
    if (page === maxPages) partial = true;
  }
  const allLinks = [...links.values()].slice(0, 5_000);
  if (links.size > allLinks.length) partial = true;
  let detailFailed = false;
  const records: unknown[] = new Array(allLinks.length);
  let cursor = 0;
  const detailWorker = async () => {
    while (cursor < allLinks.length) {
      const index = cursor++;
      const link = allLinks[index]!;
      const known = deps.getKnownVacancy?.(link.id);
      if (known?.description) {
        records[index] = {
          externalId: link.id,
          title: known.title || link.title,
          company: known.company || source.name,
          location: known.location || link.location,
          description: known.description,
          url: link.url,
          datePosted: known.publishedAt,
        };
        continue;
      }
      try {
        const html = await fetchAtsHtmlPage(link.url, deps);
        const posting = readJsonLdPostings(html)[0] ?? readJobPostingMicrodata(html)[0];
        const description = posting?.description || umantisDescription(html);
        if (!description) detailFailed = true;
        records[index] = {
          externalId: link.id,
          title: posting?.title || link.title,
          company: source.name,
          location: posting?.location || link.location,
          description: description || link.title,
          url: link.url,
          datePosted: posting?.datePosted,
        };
      } catch {
        detailFailed = true;
        records[index] = {
          externalId: link.id,
          title: link.title,
          company: source.name,
          location: link.location,
          description: link.title,
          url: link.url,
        };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, allLinks.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, records.filter(Boolean), {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
  return partial || detailFailed ? { vacancies, partial: true } : vacancies;
}

let cvwarehouseRequestTail: Promise<void> = Promise.resolve();
let cvwarehouseNextAt = 0;
async function paceCvwarehouseRequest(deps: MultiSourceFetcherDeps): Promise<void> {
  const next = cvwarehouseRequestTail.then(async () => {
    const wait = Math.max(0, cvwarehouseNextAt - Date.now());
    if (wait > 0) await (deps.sleep ?? defaultSleep)(wait);
    cvwarehouseNextAt = Date.now() + 500;
  });
  cvwarehouseRequestTail = next.catch(() => {});
  await next;
}

async function fetchCvwarehouseBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(board)) {
    throw new Error('cvwarehouse: invalid companyGuid');
  }
  const baseUrl = 'https://jobpage.cvwarehouse.com/?' +
    new URLSearchParams({ companyGuid: board }).toString();
  const target = new URL(source.targetUrl);
  if (target.protocol !== 'https:' || target.hostname.toLowerCase() !== 'jobpage.cvwarehouse.com' ||
      target.pathname !== '/' || target.searchParams.get('companyGuid')?.toLowerCase() !== board.toLowerCase()) {
    throw new Error('cvwarehouse: unexpected career page URL');
  }
  const getPage = async (url: string): Promise<string> => {
    await paceCvwarehouseRequest(deps);
    return withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) => {
      const response = await fetch(url, {
        headers: { ...FETCH_HEADERS, Accept: 'text/html,application/xhtml+xml' },
        signal,
      });
      if (!response.ok) throw unreachableError(response);
      return response.text();
    });
  };
  const getAttr = (attrs: string, name: string): string => {
    const pattern = new RegExp(name + "=[\"']([^\"']*)[\"']", 'i');
    return pattern.exec(attrs)?.[1] ?? '';
  };
  const listItems = new Map<string, { id: string; title: string; city: string; region: string; workType: string; schedule: string; countryId: string }>();
  const detailBodies = new Map<string, { description: string; canonical: string }>();
  const sectionIds = new Set<string>();
  let partial = false;
  const parsePage = (html: string): boolean => {
    if (!/<body\b[^>]*class=["'][^"']*\bhome\b/i.test(html)) return false;
    for (const opening of html.matchAll(/<([a-z0-9]+)\b[^>]*\bdata-jobdetail-job-id=["']([^"']+)["'][^>]*>/gi)) {
      const id = (opening[2] ?? '').trim();
      const inner = elementInnerHtml(html, opening[1] ?? '', opening);
      if (!id || !inner) continue;
      const descOpening = /<([a-z0-9]+)\b(?=[^>]*class=["'][^"']*\bjobDescriptionText\b[^"']*["'])[^>]*>/i.exec(inner.content);
      const desc = descOpening
        ? elementInnerHtml(inner.content, descOpening[1] ?? '', descOpening)?.content ?? ''
        : '';
      detailBodies.set(id, {
        description: gustoHtmlText(desc),
        canonical: getAttr(opening[0] ?? '', 'data-canonical-url'),
      });
    }
    for (const opening of html.matchAll(/<([a-z0-9]+)\b[^>]*\bdata-item-collection(?:=["'][^"']*["'])?[^>]*>/gi)) {
      const inner = elementInnerHtml(html, opening[1] ?? '', opening);
      if (!inner) continue;
      for (const anchor of inner.content.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
        const attrs = anchor[1] ?? '';
        if (!/\bjobLink\b/i.test(getAttr(attrs, 'class'))) continue;
        const id = getAttr(attrs, 'data-jobid').trim();
        const title = gustoHtmlText(anchor[2] ?? '');
        if (!id || !title || /candidatura[s]? espont|spontane? sollicitatie|spontaneous application|open application|open sollicitatie|candidature spontan|initiativbewerbung/i.test(title)) continue;
        const regionRaw = getAttr(opening[0] ?? '', 'data-filter-region') || getAttr(inner.content, 'data-filter-region');
        let regions = '';
        try {
          const decoded = regionRaw.replace(/&quot;/gi, '"').replace(/&amp;/gi, '&');
          const parsed = JSON.parse(decoded) as unknown;
          regions = Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === 'string').join(', ') : '';
        } catch {
          regions = regionRaw;
        }
        listItems.set(id, {
          id,
          title,
          city: getAttr(opening[0] ?? '', 'data-filter-city') || getAttr(inner.content, 'data-filter-city'),
          region: regions,
          workType: getAttr(opening[0] ?? '', 'data-filter-worktype'),
          schedule: getAttr(opening[0] ?? '', 'data-filter-workschedule'),
          countryId: getAttr(opening[0] ?? '', 'data-filter-country'),
        });
      }
    }
    for (const anchor of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
      const href = getAttr(anchor[1] ?? '', 'href');
      if (!href) continue;
      try {
        const url = new URL(href.replace(/&amp;/gi, '&'), baseUrl);
        if (url.protocol !== 'https:' || url.hostname.toLowerCase() !== 'jobpage.cvwarehouse.com' ||
            (url.pathname !== '/' && url.pathname !== '')) continue;
        if (url.searchParams.get('companyGuid')?.toLowerCase() !== board.toLowerCase()) continue;
        const section = url.searchParams.get('section') ?? '';
        if (/^[0-9a-f-]{36}$/i.test(section)) sectionIds.add(section);
      } catch {
        continue;
      }
    }
    return true;
  };

  const home = await getPage(baseUrl);
  if (!parsePage(home)) throw new Error('cvwarehouse: home page is not a career page');
  if (sectionIds.size > 100) return { vacancies: [], partial: true };
  for (const section of sectionIds) {
    const sectionUrl = new URL(baseUrl);
    sectionUrl.searchParams.set('section', section);
    try {
      const html = await getPage(sectionUrl.toString());
      if (!parsePage(html)) partial = true;
    } catch {
      partial = true;
    }
  }

  const records = [...listItems.values()].map((item) => {
    const detail = detailBodies.get(item.id);
    let url = baseUrl + '&job=' + encodeURIComponent(item.id);
    if (detail?.canonical) {
      try {
        const canonical = new URL(detail.canonical.replace(/&amp;/gi, '&'));
        if (canonical.protocol === 'https:' && canonical.hostname.toLowerCase() === 'jobpage.cvwarehouse.com' &&
            canonical.searchParams.get('companyGuid')?.toLowerCase() === board.toLowerCase() &&
            canonical.searchParams.get('job') === item.id) {
          canonical.searchParams.delete('channel');
          url = canonical.toString();
        }
      } catch {
        // Keep the canonical companyGuid/job link.
      }
    }
    const employment = (item.workType + ' ' + item.schedule).toLowerCase();
    const employmentType =
      /intern|stagiaire|estágio/.test(employment) ? 'internship'
        : /freelance|indépendant|zelfstandige|independente/.test(employment) ? 'contract'
          : /full[ -]?time|voltijds|tempo inteiro|temps plein|vollzeit/.test(employment) ? 'full_time'
            : /part[ -]?time|deeltijds|halftijds|tempo parcial|temps partiel|teilzeit/.test(employment) ? 'part_time'
              : undefined;
    const location = [item.city, item.region].filter(Boolean).join(', ');
    return {
      externalId: item.id,
      title: item.title,
      company: source.name,
      location,
      employmentType,
      description: detail?.description || item.title,
      url,
    };
  });
  if (records.some((record) => !detailBodies.get(record.externalId)?.description)) partial = true;
  const vacancies = normalizeJsonSource(source.id, records, {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
  return partial ? { vacancies, partial: true } : vacancies;
}

async function fetchPotokBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(board)) throw new Error('potok: invalid tenant slug');
  const listingUrl = 'https://' + board.toLowerCase() + '.potok.io/open/jobs/';
  const target = new URL(source.targetUrl);
  if (target.protocol !== 'https:' || target.toString() !== listingUrl) {
    throw new Error('potok: unexpected listing URL');
  }
  const html = await fetchAtsHtmlPage(listingUrl, deps);
  if (!/<[^>]*class=["'][^"']*\bpostings-wrapper\b[^"']*["']/i.test(html)) {
    throw new Error('potok: postings wrapper missing');
  }
  const postings = new Map<string, { id: string; title: string; location: string; team: string; url: string }>();
  const groupOpenings = [...html.matchAll(/<([a-z0-9]+)\b[^>]*class=["'][^"']*\bpostings-group\b[^"']*["'][^>]*>/gi)];
  for (const groupOpening of groupOpenings) {
    const group = elementInnerHtml(html, groupOpening[1] ?? '', groupOpening);
    if (!group) continue;
    const teamOpening = /<([a-z0-9]+)\b[^>]*class=["'][^"']*\bposting-category-title\b[^"']*["'][^>]*>/i.exec(group.content);
    const team = teamOpening
      ? gustoHtmlText(elementInnerHtml(group.content, teamOpening[1] ?? '', teamOpening)?.content ?? '')
      : '';
    for (const cardOpening of group.content.matchAll(/<([a-z0-9]+)\b[^>]*class=["'][^"']*\bposting\b[^"']*["'][^>]*>/gi)) {
      const card = elementInnerHtml(group.content, cardOpening[1] ?? '', cardOpening);
      if (!card) continue;
      const linkMatches = [...card.content.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)];
      for (const linkMatch of linkMatches) {
        const attrs = linkMatch[1] ?? '';
        const className = /class=["']([^"']*)["']/i.exec(attrs)?.[1] ?? '';
        if (!/\bposting-title\b/i.test(className)) continue;
        const inner = linkMatch[2] ?? '';
        const href = /href=["']([^"']+)["']/i.exec(attrs)?.[1] ?? '';
        const id = /\/open\/jobs\/([0-9]+)(?:[?#]|$)/i.exec(href)?.[1] ?? '';
        const titleHtml = /<h5\b[^>]*>([\s\S]*?)<\/h5>/i.exec(inner)?.[1] ?? inner;
        const title = gustoHtmlText(titleHtml);
        const locationOpening = /<([a-z0-9]+)\b(?=[^>]*class=["'][^"']*\bsort-by-location\b[^"']*["'])[^>]*>/i.exec(inner);
        const location = locationOpening
          ? gustoHtmlText(elementInnerHtml(inner, locationOpening[1] ?? '', locationOpening)?.content ?? '')
          : '';
        if (!id || !title) continue;
        postings.set(id, {
          id,
          title,
          location,
          team,
          url: 'https://' + board.toLowerCase() + '.potok.io/open/jobs/' + id,
        });
        break;
      }
    }
  }
  const partial = postings.size > 5_000;
  const items = [...postings.values()].slice(0, 5_000);
  let detailFailed = false;
  const records: unknown[] = new Array(items.length);
  let cursor = 0;
  const detailWorker = async () => {
    while (cursor < items.length) {
      const index = cursor++;
      const item = items[index]!;
      const known = deps.getKnownVacancy?.(item.id);
      if (known?.description) {
        records[index] = {
          externalId: item.id,
          title: known.title || item.title,
          company: known.company || source.name,
          location: known.location || item.location,
          description: known.description,
          url: item.url,
          datePosted: known.publishedAt,
          isRemote: known.isRemote === true,
        };
        continue;
      }
      try {
        const detail = await fetchAtsHtmlPage(item.url, deps);
        const bodyOpening = /<([a-z0-9]+)\b[^>]*class=["'][^"']*\bplain-list\b[^"']*["'][^>]*>/i.exec(detail);
        const body = bodyOpening
          ? gustoHtmlText(elementInnerHtml(detail, bodyOpening[1] ?? '', bodyOpening)?.content ?? '')
          : '';
        const headline = /<([a-z0-9]+)\b[^>]*class=["'][^"']*\bposting-headline\b[^"']*["'][^>]*>([\s\S]*?)<\/\1>/i.exec(detail)?.[2] ?? '';
        const schedules = [...headline.matchAll(/<([a-z0-9]+)\b[^>]*class=["'][^"']*\bposting-category\b[^"']*sort-by-time[^"']*["'][^>]*>([\s\S]*?)<\/\1>/gi)]
          .map((match) => gustoHtmlText(match[2] ?? ''));
        const workMode = /remote/i.test(schedules[1] ?? '') ? 'remote' : '';
        if (!body) detailFailed = true;
        records[index] = {
          externalId: item.id,
          title: item.title,
          company: source.name,
          location: item.location,
          description: body || item.title,
          url: item.url,
          isRemote: workMode === 'remote' || /remote/i.test(item.location),
        };
      } catch {
        detailFailed = true;
        records[index] = {
          externalId: item.id,
          title: item.title,
          company: source.name,
          location: item.location,
          description: item.title,
          url: item.url,
        };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, items.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, records.filter(Boolean), {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
  return partial || detailFailed ? { vacancies, partial: true } : vacancies;
}

let idealtraitsRequestTail: Promise<void> = Promise.resolve();
let idealtraitsNextAt = 0;
async function paceIdealtraitsRequest(deps: MultiSourceFetcherDeps): Promise<void> {
  const next = idealtraitsRequestTail.then(async () => {
    const wait = Math.max(0, idealtraitsNextAt - Date.now());
    if (wait > 0) await (deps.sleep ?? defaultSleep)(wait);
    idealtraitsNextAt = Date.now() + 667;
  });
  idealtraitsRequestTail = next.catch(() => {});
  await next;
}

async function fetchIdealtraitsBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[1-9][0-9]*$/.test(board)) throw new Error('idealtraits: invalid business id');
  const target = new URL(source.targetUrl);
  const encoded = btoa(board);
  if (
    target.protocol !== 'https:' ||
    target.hostname.toLowerCase() !== 'app.idealtraits.com' ||
    target.pathname !== '/company/' + encoded + '/careers'
  ) throw new Error('idealtraits: unexpected career listing URL');

  const cardsById = new Map<string, { id: string; url: string; title: string }>();
  let declaredCount: number | undefined;
  let partial = false;
  const maxPages = 50;
  for (let page = 1; page <= maxPages; page++) {
    const pageUrl = new URL(target);
    pageUrl.searchParams.set('page', String(page));
    let payload: Record<string, unknown>;
    try {
      await paceIdealtraitsRequest(deps);
      payload = await withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) => {
        const response = await fetch(pageUrl.toString(), {
          headers: { ...FETCH_HEADERS, Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
          signal,
        });
        if (!response.ok) throw unreachableError(response);
        return objectRecord(JSON.parse(await readAtsBody(response)) as unknown);
      });
    } catch (error) {
      if (page === 1) throw error;
      partial = true;
      break;
    }
    const joblist = typeof payload.joblist === 'string' ? payload.joblist : '';
    const count = Number(payload.jobcount);
    if (!joblist || !Number.isInteger(count) || count < 0) {
      if (page === 1 && count === 0 && joblist === '') {
        declaredCount = 0;
        break;
      }
      if (page === 1) throw new Error('idealtraits: listing payload missing');
      partial = true;
      break;
    }
    if (declaredCount !== undefined && declaredCount !== count) {
      partial = true;
      break;
    }
    declaredCount = count;
    const fragment = joblist.replace(/<!--[\s\S]*?-->/g, '');
    for (const opening of fragment.matchAll(/<([a-z0-9]+)\b[^>]*\bclass=["'][^"']*\bopportunity-card\b[^"']*["'][^>]*>/gi)) {
      const attrs = opening[0] ?? '';
      const card = elementInnerHtml(fragment, opening[1] ?? '', opening);
      if (!card) continue;
      const link = /data-landingpage=["']([^"']+)["']/i.exec(attrs)?.[1] ?? '';
      const id = /\/career\/[^/]+\/(\d+)[a-z]*$/i.exec(link)?.[1] ?? '';
      const titleHtml = /<h5\b[^>]*>([\s\S]*?)<\/h5>/i.exec(card.content)?.[1] ?? '';
      const title = gustoHtmlText(titleHtml);
      if (!id || !title) continue;
      try {
        const url = new URL(link, 'https://app.idealtraits.com');
        if (url.protocol === 'https:' && url.hostname.toLowerCase() === 'app.idealtraits.com') {
          cardsById.set(id, { id, url: url.toString(), title });
        }
      } catch {
        continue;
      }
    }
    if (cardsById.size >= count) break;
    if (cardsById.size === 0 || page === maxPages) {
      partial = true;
      break;
    }
  }
  if (declaredCount === undefined) throw new Error('idealtraits: jobcount missing');
  if (cardsById.size < declaredCount) partial = true;

  let detailFailed = false;
  let newDetailCount = 0;
  const records: unknown[] = new Array(cardsById.size);
  const cards = [...cardsById.values()];
  let cursor = 0;
  const detailBudget = 300;
  const detailWorker = async () => {
    while (cursor < cards.length) {
      const index = cursor++;
      const card = cards[index]!;
      const known = deps.getKnownVacancy?.(card.id);
      if (known?.description) {
        records[index] = {
          externalId: card.id,
          title: known.title || card.title,
          company: known.company || source.name,
          location: known.location,
          remote: known.isRemote === true,
          description: known.description,
          url: card.url,
          datePosted: known.publishedAt,
          employmentType: known.employmentType,
        };
        continue;
      }
      if (newDetailCount >= detailBudget) {
        partial = true;
        records[index] = {
          externalId: card.id,
          title: card.title,
          company: source.name,
          description: card.title,
          url: card.url,
        };
        continue;
      }
      newDetailCount += 1;
      try {
        await paceIdealtraitsRequest(deps);
        const html = await withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) => {
          const response = await fetch(card.url, {
            headers: { ...FETCH_HEADERS, Accept: 'text/html,application/xhtml+xml' },
            signal,
          });
          if (!response.ok) throw unreachableError(response);
          return response.text();
        });
        const posting = readJsonLdPostings(html)[0];
        if (!posting?.description) detailFailed = true;
        records[index] = {
          externalId: card.id,
          title: posting?.title || card.title,
          company: source.name,
          location: posting?.location,
          isRemote: posting?.remote === true,
          description: posting?.description || card.title,
          url: card.url,
          datePosted: posting?.datePosted,
          employmentType: '',
        };
      } catch {
        detailFailed = true;
        records[index] = {
          externalId: card.id,
          title: card.title,
          company: source.name,
          description: card.title,
          url: card.url,
        };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, cards.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, records.filter(Boolean), {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
  return partial || detailFailed ? { vacancies, partial: true } : vacancies;
}

async function fetchRecruteiBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(board)) throw new Error('recrutei: invalid tenant slug');
  const target = new URL(source.targetUrl);
  const expectedPath = '/api/v2/vacancies/per-departments/' + encodeURIComponent(board);
  if (target.protocol !== 'https:' || target.hostname.toLowerCase() !== 'api.recrutei.com.br' ||
      target.pathname !== expectedPath) throw new Error('recrutei: unexpected listing endpoint');
  const listing = await withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) => {
    const response = await fetch(target.toString(), {
      method: 'POST',
      headers: { ...FETCH_HEADERS, Accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify({ search: '' }),
      signal,
    });
    if (!response.ok) throw unreachableError(response);
    return objectRecord(JSON.parse(await readAtsBody(response)) as unknown);
  });
  const data = objectRecord(listing.data);
  const departments = data.vacancies;
  const total = Number(data.total);
  if (!Array.isArray(departments) || !Number.isInteger(total) || total < 0) {
    throw new Error('recrutei: vacancy listing incomplete');
  }
  const items = departments.flatMap((raw) => {
    const department = objectRecord(raw);
    return Array.isArray(department.items) ? department.items.map(objectRecord) : [];
  });
  if (items.length !== total) throw new Error('recrutei: declared total disagrees with department items');

  let detailFailed = false;
  const records: unknown[] = new Array(items.length);
  let cursor = 0;
  const detailWorker = async () => {
    while (cursor < items.length) {
      const index = cursor++;
      const item = items[index]!;
      const rawId = item.id;
      const id = typeof rawId === 'number' ? String(rawId) : gemText(rawId);
      const title = gemText(item.title);
      const rawPublicUrl = gemText(item.public_link);
      if (!id || !title || !rawPublicUrl) {
        detailFailed = true;
        continue;
      }
      let url = '';
      try {
        const candidate = new URL(rawPublicUrl, 'https://jobs.recrutei.com.br');
        if (candidate.protocol === 'https:' && candidate.hostname.toLowerCase() === 'jobs.recrutei.com.br') {
          url = candidate.toString();
        }
      } catch {
        // Invalid public links are left out rather than redirected to a foreign host.
      }
      if (!url) {
        detailFailed = true;
        continue;
      }
      const location = Array.isArray(item.location)
        ? item.location.map(gemText).filter(Boolean).join(', ')
        : gemText(item.location);
      const company = gemText(item.company_name) || source.name;
      const regime = gemText(item.regime);
      const known = deps.getKnownVacancy?.(id);
      if (known?.description) {
        records[index] = {
          externalId: id,
          title: known.title || title,
          company: known.company || company,
          location: known.location || location,
          description: known.description,
          url,
          datePosted: known.publishedAt,
          employmentType: known.employmentType || regime,
        };
        continue;
      }
      try {
        const html = await fetchAtsHtmlPage(url, deps);
        const posting = readJsonLdPostings(html)[0];
        if (!posting?.description) detailFailed = true;
        records[index] = {
          externalId: id,
          title: posting?.title || title,
          company,
          location: location || posting?.location || '',
          isRemote: /remote|remoto/i.test(location) || posting?.remote === true,
          description: posting?.description || title,
          url,
          datePosted: posting?.datePosted,
          employmentType: regime,
        };
      } catch {
        detailFailed = true;
        records[index] = {
          externalId: id,
          title,
          company,
          location,
          description: title,
          url,
          employmentType: regime,
        };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, items.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, records.filter(Boolean), {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
  return detailFailed ? { vacancies, partial: true } : vacancies;
}

async function fetchEpreselecBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(board)) throw new Error('epreselec: invalid site label');
  const listUrl = 'https://' + board.toLowerCase() + '.epreselec.com/Ofertas/Ofertas.aspx';
  const target = new URL(source.targetUrl);
  if (target.protocol !== 'https:' || target.toString() !== listUrl) {
    throw new Error('epreselec: unexpected listing URL');
  }
  const getHtml = async (url: string): Promise<{ status: number; body: string }> => {
    const sleep = deps.sleep ?? defaultSleep;
    for (let attempt = 1; attempt <= 8; attempt++) {
      const result = await withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) => {
        const response = await fetch(url, {
          headers: { ...FETCH_HEADERS, Accept: 'text/html,application/xhtml+xml' },
          signal,
        });
        return { status: response.status, body: await readAtsBody(response) };
      });
      if (result.status !== 405 || attempt === 8) return result;
      await sleep(5_000);
    }
    return { status: 0, body: '' };
  };
  const page = await getHtml(listUrl);
  if (page.status !== 200) throw new Error('epreselec: listing request failed with status ' + page.status);
  const totalFragment = /<[^>]*class=["'][^"']*\btotal-vacancies\b[^"']*["'][^>]*>([\s\S]*?)<\/[^>]+>/i.exec(page.body)?.[1] ?? '';
  const totalText = gustoHtmlText(totalFragment);
  const totalMatch = /Total ofertas:\s*([0-9]+)/i.exec(totalText);
  let total = totalMatch ? Number(totalMatch[1]) : -1;
  if (total < 0 && /id=["']ctl00_CPH_Body_pnlVacanciesList["']/i.test(page.body)) total = 0;
  if (total < 0) throw new Error('epreselec: offer list/count missing');

  const offers = new Map<string, { id: string; title: string; company: string; place: string; date: string }>();
  for (const match of page.body.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const attrs = match[1] ?? '';
    const id = /data_idoferta=["']([^"']+)["']/i.exec(attrs)?.[1]?.trim() ?? '';
    if (!id || offers.has(id)) continue;
    let title = '';
    let company = '';
    let place = '';
    let date = '';
    for (const span of (match[2] ?? '').matchAll(/<span\b([^>]*)>([\s\S]*?)<\/span>/gi)) {
      const cls = /class=["']([^"']*)["']/i.exec(span[1] ?? '')?.[1] ?? '';
      const value = gustoHtmlText(span[2] ?? '');
      if (/\bop-titulo\b/i.test(cls)) title = value;
      else if (/\bop-perfil\b/i.test(cls)) company = value;
      else if (/\bop-provincia\b/i.test(cls)) place = value;
      else if (/\bop-fecha\b/i.test(cls)) date = value;
    }
    if (!title) title = gustoHtmlText(match[2] ?? '');
    if (title) offers.set(id, { id, title, company, place, date });
  }
  if (offers.size !== total) throw new Error('epreselec: listed ' + offers.size + ' offers, page declares ' + total);

  let partial = false;
  let detailFailed = false;
  let fresh = 0;
  const records: unknown[] = new Array(offers.size);
  const list = [...offers.values()];
  let cursor = 0;
  const detailWorker = async () => {
    while (cursor < list.length) {
      const index = cursor++;
      const offer = list[index]!;
      const url = listUrl + '?id_oferta=' + encodeURIComponent(offer.id);
      const known = deps.getKnownVacancy?.(offer.id);
      if (known?.description) {
        records[index] = {
          externalId: offer.id,
          title: known.title || offer.title,
          company: known.company || offer.company || source.name,
          location: known.location || offer.place,
          description: known.description,
          url,
          datePosted: known.publishedAt || offer.date,
        };
        continue;
      }
      if (fresh >= 120) {
        partial = true;
        records[index] = {
          externalId: offer.id,
          title: offer.title,
          company: offer.company || source.name,
          location: offer.place,
          description: offer.title,
          url,
          datePosted: offer.date,
        };
        continue;
      }
      fresh += 1;
      try {
        const response = await getHtml(url);
        if (response.status !== 200) {
          detailFailed = true;
          records[index] = {
            externalId: offer.id,
            title: offer.title,
            company: offer.company || source.name,
            location: offer.place,
            description: offer.title,
            url,
            datePosted: offer.date,
          };
          continue;
        }
        const panelOpening = /<([a-z0-9]+)\b[^>]*class=["'][^"']*\bonepage-oferta\b[^"']*["'][^>]*>/i.exec(response.body);
        const panel = panelOpening ? elementInnerHtml(response.body, panelOpening[1] ?? '', panelOpening)?.content ?? '' : '';
        const field = (name: string): string => {
          const fieldPattern = new RegExp("<[^>]*\\\\bid=[\\\"']ctl00_CPH_Body_" + name + "[\\\"'][^>]*>([\\\\s\\\\S]*?)<\\\\/[^>]+>", 'i');
          const html = fieldPattern.exec(panel)?.[1] ?? '';
          return gustoHtmlText(html);
        };
        const paragraphs: string[] = [];
        for (const pair of panel.matchAll(/<h3\b[^>]*>([\s\S]*?)<\/h3>\s*<p\b[^>]*>([\s\S]*?)<\/p>/gi)) {
          const heading = gustoHtmlText(pair[1] ?? '');
          const text = gustoHtmlText(pair[2] ?? '');
          if (text) paragraphs.push((heading ? heading + ': ' : '') + text);
        }
        const description = paragraphs.join('\n\n');
        if (!description) detailFailed = true;
        const city = field('lLocalidadText');
        const province = field('lProvinciaText') || offer.place.split(',')[0] || '';
        const country = field('lPaisText') || (offer.place.includes(',') ? offer.place.split(',').slice(1).join(',').trim() : 'España');
        records[index] = {
          externalId: offer.id,
          title: field('lDescripcion') || offer.title,
          company: field('lEmpresaText') || offer.company || source.name,
          location: [city, province, country].filter(Boolean).join(', '),
          description: description || offer.title,
          url,
          datePosted: offer.date,
        };
      } catch {
        detailFailed = true;
        records[index] = {
          externalId: offer.id,
          title: offer.title,
          company: offer.company || source.name,
          location: offer.place,
          description: offer.title,
          url,
          datePosted: offer.date,
        };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(2, list.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, records.filter(Boolean), {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
  return partial || detailFailed ? { vacancies, partial: true } : vacancies;
}

const njoynRequestTails = new Map<string, Promise<void>>();
const njoynNextRequestAt = new Map<string, number>();
async function withNjoynRequest<T>(
  board: string,
  deps: MultiSourceFetcherDeps,
  request: () => Promise<T>,
): Promise<T> {
  const previous = njoynRequestTails.get(board) ?? Promise.resolve();
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => { release = resolve; });
  njoynRequestTails.set(board, previous.then(() => gate));
  await previous;
  try {
    const wait = Math.max(0, (njoynNextRequestAt.get(board) ?? 0) - Date.now());
    if (wait > 0) await (deps.sleep ?? defaultSleep)(wait);
    return await request();
  } finally {
    njoynNextRequestAt.set(board, Date.now() + 5_000);
    release();
  }
}

async function fetchNjoynBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  const [tenant = '', site = '', clid = ''] = board.toLowerCase().split('/');
  if (!/^[a-z0-9-]+$/.test(tenant) || tenant === 'clients' ||
      !/^[a-z0-9_-]+$/.test(site) || !/^[0-9]+$/.test(clid)) {
    throw new Error('njoyn: board must be tenant/site/client id');
  }
  const host = tenant + '.njoyn.com';
  const base = 'https://' + host + '/' + site + '/xweb/xweb.asp';
  const listingUrl = (page: number): string => base + '?' + new URLSearchParams({
    NTKN: 'c',
    clid,
    Page: 'joblisting',
    lang: '1',
    pn: String(page),
  }).toString();
  const target = new URL(source.targetUrl);
  if (target.protocol !== 'https:' || target.hostname.toLowerCase() !== host ||
      target.pathname.toLowerCase() !== ('/' + site + '/xweb/xweb.asp').toLowerCase() ||
      target.searchParams.get('clid') !== clid || target.searchParams.get('Page')?.toLowerCase() !== 'joblisting') {
    throw new Error('njoyn: unexpected listing URL');
  }
  const getHtml = async (url: string): Promise<string> => withNjoynRequest(board, deps, async () => {
    return withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) => {
      const response = await fetch(url, {
        headers: { ...FETCH_HEADERS, Accept: 'text/html,application/xhtml+xml' },
        signal,
      });
      const html = await readAtsBody(response);
      const resolvedHost = (() => {
        try {
          return new URL(response.url || url).hostname.toLowerCase();
        } catch {
          return '';
        }
      })();
      if (resolvedHost !== host || /XWP10022|Radware Block Page|validate\.perfdrive\.com/i.test(html)) {
        throw new Error('njoyn: site refused this egress');
      }
      if (!response.ok) throw unreachableError(response);
      return html;
    });
  });
  type NjoynRow = { id: string; brid: string; title: string; city: string; country: string; remote: boolean };
  const parseListingPage = (html: string, page: number): { current: number; pages: number; rows: NjoynRow[] } => {
    const tableOpening =
      /<([a-z0-9]+)\b(?=[^>]*class=["'][^"']*\btable-result-search\b[^"']*["'])[^>]*>/i.exec(html) ??
      /<([a-z0-9]+)\b(?=[^>]*id=["']searchtable["'])[^>]*>/i.exec(html);
    const pager = /Page\s+(\d+)\s+of\s+(\d+)/i.exec(gustoHtmlText(html));
    if (!tableOpening) {
      if (!pager && /no (?:current )?(?:openings|vacancies|jobs)/i.test(html)) return { current: page, pages: 0, rows: [] };
      throw new Error('njoyn: listing table missing');
    }
    const table = elementInnerHtml(html, tableOpening[1] ?? '', tableOpening);
    if (!table) throw new Error('njoyn: listing table is incomplete');
    const headerRow = /<tr\b[^>]*>([\s\S]*?)<\/tr>/i.exec(table.content)?.[1] ?? '';
    const headers = [...headerRow.matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/gi)]
      .map((match) => gustoHtmlText(match[1] ?? '').toLowerCase());
    const titleIndex = headers.indexOf('title');
    const cityIndex = headers.indexOf('city');
    const countryIndex = headers.indexOf('country');
    const rows: NjoynRow[] = [];
    for (const tr of table.content.matchAll(/<tr\b([^>]*)>([\s\S]*?)<\/tr>/gi)) {
      const attrs = tr[1] ?? '';
      const content = tr[2] ?? '';
      const cells = [...content.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((match) => gustoHtmlText(match[1] ?? ''));
      const href = /<a\b[^>]*href=["']([^"']+)["']/i.exec(content)?.[1] ?? '';
      if (!href) continue;
      let id = '';
      let brid = '';
      try {
        const url = new URL(href.replace(/&amp;/gi, '&'), base);
        for (const [key, value] of url.searchParams) {
          if (key.toLowerCase() === 'jobid') id = value.trim();
          if (key.toLowerCase() === 'brid') brid = value.trim();
        }
      } catch {
        continue;
      }
      const linkText = gustoHtmlText(/<a\b[^>]*>([\s\S]*?)<\/a>/i.exec(content)?.[1] ?? '');
      const title = cells[titleIndex] || linkText;
      if (!id || !title) continue;
      rows.push({
        id,
        brid,
        title,
        city: cells[cityIndex] || '',
        country: cells[countryIndex] || '',
        remote: /remotework=["']true["']/i.test(attrs),
      });
    }
    if (!pager) {
      if (rows.length === 0) return { current: page, pages: 0, rows: [] };
      throw new Error('njoyn: listing rows have no pager');
    }
    return { current: Number(pager[1]), pages: Number(pager[2]), rows };
  };

  const rows = new Map<string, NjoynRow>();
  let lastPages: number | undefined;
  let partial = false;
  const maxPages = 200;
  for (let page = 1; page <= maxPages; page++) {
    const html = await getHtml(listingUrl(page));
    const parsed = parseListingPage(html, page);
    if (parsed.pages === 0) break;
    if (parsed.current !== page || !Number.isInteger(parsed.pages) || parsed.pages < 1 ||
        (lastPages !== undefined && lastPages !== parsed.pages)) {
      throw new Error('njoyn: listing pagination changed or does not match request');
    }
    lastPages = parsed.pages;
    let added = 0;
    for (const row of parsed.rows) {
      if (!rows.has(row.id)) {
        rows.set(row.id, row);
        added += 1;
      }
    }
    if (page >= parsed.pages) break;
    if (added === 0) throw new Error('njoyn: listing page repeated without advancing');
    if (page === maxPages) partial = true;
  }

  let detailFailed = false;
  let newDetails = 0;
  const records: unknown[] = new Array(rows.size);
  const items = [...rows.values()];
  for (let index = 0; index < items.length; index++) {
    const row = items[index]!;
    const externalId = row.id;
    const detailUrl = base + '?' + new URLSearchParams({
      NTKN: 'c',
      clid,
      Page: 'JobDetails',
      Jobid: row.id,
      ...(row.brid ? { BRID: row.brid } : {}),
      lang: '1',
    }).toString();
    const known = deps.getKnownVacancy?.(externalId);
    if (known?.description) {
      records[index] = {
        externalId,
        title: known.title || row.title,
        company: known.company || source.name,
        location: known.location || [row.city, row.country].filter(Boolean).join(', '),
        description: known.description,
        url: detailUrl,
        datePosted: known.publishedAt,
        isRemote: known.isRemote === true || row.remote,
        employmentType: known.employmentType,
      };
      continue;
    }
    if (newDetails >= 500) {
      partial = true;
      records[index] = {
        externalId,
        title: row.title,
        company: source.name,
        location: [row.city, row.country].filter(Boolean).join(', '),
        description: row.title,
        url: detailUrl,
        isRemote: row.remote,
      };
      continue;
    }
    newDetails += 1;
    try {
      const html = await getHtml(detailUrl);
      const posting = readJsonLdPostings(html)[0];
      const contentOpening =
        /<([a-z0-9]+)\b(?=[^>]*class=["'][^"']*\bjob-posting-content\b[^"']*["'])[^>]*>/i.exec(html) ??
        /<([a-z0-9]+)\b(?=[^>]*id=["']njnContentContainer["'])[^>]*>/i.exec(html);
      const content = contentOpening
        ? gustoHtmlText(elementInnerHtml(html, contentOpening[1] ?? '', contentOpening)?.content ?? '')
        : '';
      const description = content || posting?.description || '';
      if (!posting || !description) detailFailed = true;
      records[index] = {
        externalId,
        title: posting?.title || row.title,
        company: source.name,
        location: posting?.location || [row.city, row.country].filter(Boolean).join(', '),
        description: description || row.title,
        url: detailUrl,
        datePosted: posting?.datePosted,
        isRemote: row.remote || posting?.remote === true,
      };
    } catch {
      detailFailed = true;
      records[index] = {
        externalId,
        title: row.title,
        company: source.name,
        location: [row.city, row.country].filter(Boolean).join(', '),
        description: row.title,
        url: detailUrl,
        isRemote: row.remote,
      };
    }
  }
  const vacancies = normalizeJsonSource(source.id, records.filter(Boolean), {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
  return partial || detailFailed ? { vacancies, partial: true } : vacancies;
}

async function fetchTrinethireBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[0-9]+(?:-[a-z0-9-]+)?$/i.test(board)) throw new Error('trinethire: invalid company path');
  const listingUrl = 'https://app.trinethire.com/companies/' + encodeURIComponent(board) + '/jobs';
  const target = new URL(source.targetUrl);
  if (target.protocol !== 'https:' || target.toString() !== listingUrl) {
    throw new Error('trinethire: unexpected listing URL');
  }
  const html = await fetchAtsHtmlPage(listingUrl, deps);
  const rows: Array<{ id: string; url: string; title: string; type: string; label: string }> = [];
  const seen = new Set<string>();
  for (const tr of html.matchAll(/<tr\b([^>]*)>([\s\S]*?)<\/tr>/gi)) {
    const attrs = tr[1] ?? '';
    if (!/\bclass=["'][^"']*\bjob\b[^"']*["']/i.test(attrs)) continue;
    const row = tr[2] ?? '';
    let id = '';
    let url = '';
    let title = '';
    const anchor = /<a\b([^>]*)>([\s\S]*?)<\/a>/i.exec(row);
    if (anchor) {
      const href = /href=["']([^"']+)["']/i.exec(anchor[1] ?? '')?.[1] ?? '';
      try {
        const candidate = new URL(href, listingUrl);
        const match = /^\/companies\/[^/]+\/jobs\/([0-9]+)(?:-[^/]*)?$/i.exec(candidate.pathname);
        if (candidate.protocol === 'https:' && candidate.hostname.toLowerCase() === 'app.trinethire.com' && match?.[1]) {
          id = match[1];
          url = candidate.toString();
        }
      } catch {
        // Skip malformed row links.
      }
      title = gustoHtmlText(anchor[2] ?? '');
    }
    const cells = [...row.matchAll(/<td\b([^>]*)>([\s\S]*?)<\/td>/gi)];
    const typeCell = cells.find((cell) => /\btype\b/i.test(/class=["']([^"']*)["']/i.exec(cell[1] ?? '')?.[1] ?? ''));
    const locationCell = cells.find((cell) => /\blocation\b/i.test(/class=["']([^"']*)["']/i.exec(cell[1] ?? '')?.[1] ?? ''));
    const type = gustoHtmlText(typeCell?.[2] ?? '');
    const label = gustoHtmlText(locationCell?.[2] ?? '');
    if (id && title && !seen.has(id)) {
      seen.add(id);
      rows.push({ id, url, title, type, label });
    }
  }
  let partial = false;
  const items = rows.slice(0, 5_000);
  if (rows.length > items.length) partial = true;
  let detailFailed = false;
  const records: unknown[] = new Array(items.length);
  let cursor = 0;
  const detailBudget = 500;
  let fresh = 0;
  const detailWorker = async () => {
    while (cursor < items.length) {
      const index = cursor++;
      const item = items[index]!;
      const known = deps.getKnownVacancy?.(item.id);
      if (known?.description) {
        records[index] = {
          externalId: item.id,
          title: known.title || item.title,
          company: known.company || source.name,
          location: known.location || item.label,
          description: known.description,
          url: item.url,
          datePosted: known.publishedAt,
          isRemote: known.isRemote === true,
          employmentType: known.employmentType,
        };
        continue;
      }
      if (fresh >= detailBudget) {
        partial = true;
        records[index] = {
          externalId: item.id,
          title: item.title,
          company: source.name,
          location: item.label,
          description: item.title,
          url: item.url,
          employmentType: item.type,
        };
        continue;
      }
      fresh += 1;
      try {
        const detail = await fetchAtsHtmlPage(item.url, deps);
        const bodyOpening = /<([a-z0-9]+)\b[^>]*class=["'][^"']*\bjob-descr\b[^"']*["'][^>]*>/i.exec(detail);
        const description = bodyOpening
          ? gustoHtmlText(elementInnerHtml(detail, bodyOpening[1] ?? '', bodyOpening)?.content ?? '')
          : '';
        const nameOpening = /<([a-z0-9]+)\b[^>]*class=["'][^"']*\bjob-name\b[^"']*["'][^>]*>/i.exec(detail);
        const title = nameOpening
          ? gustoHtmlText(elementInnerHtml(detail, nameOpening[1] ?? '', nameOpening)?.content ?? '')
          : item.title;
        const metaOpening = /<([a-z0-9]+)\b[^>]*class=["'][^"']*\bjob-meta\b[^"']*["'][^>]*>/i.exec(detail);
        const meta = metaOpening ? elementInnerHtml(detail, metaOpening[1] ?? '', metaOpening)?.content ?? '' : '';
        const address = /<li\b[^>]*class=["'][^"']*\bmap-pin-icon\b[^"']*["'][^>]*>([\s\S]*?)<\/li>/i.exec(meta)?.[1] ?? '';
        const location = gustoHtmlText(address) || item.label;
        if (!description) detailFailed = true;
        records[index] = {
          externalId: item.id,
          title: title || item.title,
          company: source.name,
          location,
          description: description || item.title,
          url: item.url,
          employmentType: item.type,
          isRemote: /remote/i.test(location),
        };
      } catch {
        detailFailed = true;
        records[index] = {
          externalId: item.id,
          title: item.title,
          company: source.name,
          location: item.label,
          description: item.title,
          url: item.url,
          employmentType: item.type,
        };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, items.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, records.filter(Boolean), {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
  return partial || detailFailed ? { vacancies, partial: true } : vacancies;
}

async function fetchBrassringBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  const match = /^([^?]+)\?partnerid=([0-9]+)&siteid=([0-9]+)$/i.exec(board);
  if (!match?.[1] || !match?.[2] || !match?.[3] ||
      !/^[a-z0-9.-]+\.brassring\.com$/i.test(match[1])) {
    throw new Error('brassring: board must be host?partnerid=...&siteid=...');
  }
  const host = match[1].toLowerCase();
  const partner = match[2];
  const site = match[3];
  const homeUrl = 'https://' + host + '/TGnewUI/Search/Home/Home?' +
    new URLSearchParams({ partnerid: partner, siteid: site }).toString();
  const target = new URL(source.targetUrl);
  if (target.protocol !== 'https:' || target.toString() !== homeUrl) {
    throw new Error('brassring: unexpected home URL');
  }
  const homeResponse = await withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) =>
    fetch(homeUrl, {
      headers: { ...FETCH_HEADERS, Accept: 'text/html,application/xhtml+xml' },
      signal,
    }),
  );
  if (!homeResponse.ok) throw unreachableError(homeResponse);
  const homeHtml = await readAtsBody(homeResponse);
  const token = /<input\b(?=[^>]*\bname=["']__RequestVerificationToken["'])(?=[^>]*\bvalue=["']([^"']+)["'])[^>]*>/i.exec(homeHtml)?.[1] ?? '';
  const sessionValue = /<input\b(?=[^>]*\bid=["']CookieValue["'])(?=[^>]*\bvalue=["']([^"']+)["'])[^>]*>/i.exec(homeHtml)?.[1] ?? '';
  if (!token || !sessionValue) throw new Error('brassring: home page did not open a posting session');
  const responseHeaders = homeResponse.headers as unknown as { getSetCookie?: () => string[]; get: (name: string) => string | null };
  const cookieValues = responseHeaders.getSetCookie?.() ?? [responseHeaders.get('set-cookie') ?? ''];
  const cookieHeader = cookieValues.map((value) => value.split(';', 1)[0]!.trim()).filter(Boolean).join('; ');
  const apiHeaders = {
    ...FETCH_HEADERS,
    Accept: 'application/json',
    'content-type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
    RFT: token,
    Referer: homeUrl,
    ...(cookieHeader ? { Cookie: cookieHeader } : {}),
  };
  const listUrl = 'https://' + host + '/TgNewUI/Search/Ajax/ProcessSortAndShowMoreJobs';
  const listBody = (pageNumber: number) => ({
    PartnerID: partner,
    SiteID: site,
    Keyword: '',
    Location: '',
    KeywordCustomSolrFields: '',
    LocationCustomSolrFields: '',
    LinkID: '',
    Latitude: 0,
    Longitude: 0,
    FacetFilterFields: { Facet: [] as string[] },
    PowerSearchOptions: { PowerSearchOption: [] as string[] },
    SortType: 'LastUpdated',
    PageNumber: pageNumber,
    EncryptedSessionValue: sessionValue,
  });

  const rows: Record<string, unknown>[] = [];
  const seen = new Set<string>();
  let totalCount: number | undefined;
  const maxPages = 200;
  for (let pageNumber = 1; pageNumber <= maxPages; pageNumber++) {
    const payload = await withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) => {
      const response = await fetch(listUrl, {
        method: 'POST',
        headers: apiHeaders,
        body: JSON.stringify(listBody(pageNumber)),
        signal,
      });
      if (!response.ok) throw unreachableError(response);
      return objectRecord(JSON.parse(await readAtsBody(response)) as unknown);
    });
    const jobsCount = Number(payload.JobsCount);
    const jobs = objectRecord(payload.Jobs);
    const list = jobs.Job;
    if (!Number.isInteger(jobsCount) || jobsCount < 0 ||
        (jobsCount > 0 && !Array.isArray(list))) {
      throw new Error('brassring: listing payload missing JobsCount or Jobs.Job');
    }
    if (totalCount !== undefined && totalCount !== jobsCount) {
      throw new Error('brassring: listing total changed during pagination');
    }
    totalCount = jobsCount;
    const items = Array.isArray(list) ? list.map(objectRecord) : [];
    for (const row of items) {
      const questions = Array.isArray(row.Questions) ? row.Questions.map(objectRecord) : [];
      const id = questions.find((question) => gemText(question.QuestionName) === 'reqid');
      const externalId = id ? gemText(id.Value) : '';
      if (externalId && !seen.has(externalId)) {
        seen.add(externalId);
        rows.push(row);
      }
    }
    if (rows.length >= jobsCount) break;
    if (items.length === 0) throw new Error('brassring: empty page before listing total');
    if (pageNumber === maxPages) throw new Error('brassring: reached listing page ceiling before total');
  }
  if (totalCount === undefined || rows.length < totalCount) {
    throw new Error('brassring: listing was incomplete');
  }

  let partial = false;
  let detailFailed = false;
  const records: unknown[] = new Array(rows.length);
  let cursor = 0;
  const detailWorker = async () => {
    while (cursor < rows.length) {
      const index = cursor++;
      const row = rows[index]!;
      const questions = Array.isArray(row.Questions) ? row.Questions.map(objectRecord) : [];
      const field = (name: string) => {
        const match = questions.find((question) => gemText(question.QuestionName).toLowerCase() === name.toLowerCase());
        return gemText(match?.Value);
      };
      const id = field('reqid');
      const title = gustoHtmlText(field('jobtitle')) || 'Open position';
      if (!id) {
        partial = true;
        continue;
      }
      const publicUrl = 'https://' + host + '/TGnewUI/Search/home/HomeWithPreLoad?' +
        new URLSearchParams({ partnerid: partner, siteid: site, PageType: 'JobDetails', jobid: id }).toString();
      const known = deps.getKnownVacancy?.(id);
      if (known?.description) {
        records[index] = {
          externalId: id,
          title: known.title || title,
          company: known.company || source.name,
          location: known.location,
          description: known.description,
          url: publicUrl,
          datePosted: known.publishedAt,
          isRemote: known.isRemote === true,
        };
        continue;
      }
      const detailBody = {
        PartnerID: partner,
        SiteID: site,
        JobID: id,
        ConfigMode: '',
        JobSiteID: site,
        EncryptedSessionValue: sessionValue,
      };
      try {
        const response = await withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) => {
          const result = await fetch('https://' + host + '/TgNewUI/Search/Ajax/JobDetails', {
            method: 'POST',
            headers: apiHeaders,
            body: JSON.stringify(detailBody),
            signal,
          });
          if (!result.ok) throw unreachableError(result);
          return objectRecord(JSON.parse(await readAtsBody(result)) as unknown);
        });
        const service = objectRecord(response.ServiceResponse);
        const posting = objectRecord(service.Jobdetails);
        if (!Object.keys(posting).length) {
          detailFailed = true;
          records[index] = {
            externalId: id, title, company: source.name, location: field('city'),
            description: title, url: publicUrl,
          };
          continue;
        }
        const detailQuestions = Array.isArray(posting.JobDetailQuestions)
          ? posting.JobDetailQuestions.map(objectRecord)
          : [];
        const descriptionParts: string[] = [];
        for (const question of detailQuestions) {
          if (gemText(question.QuestionType).toLowerCase() !== 'textarea') continue;
          const value = gemText(question.AnswerValue);
          if (!value) continue;
          const label = gemText(question.QuestionName).replace(/^<!--|-->$/g, '').trim();
          descriptionParts.push((label ? label + ': ' : '') + gustoHtmlText(value));
        }
        const locationValues: Record<string, string> = {};
        for (const question of detailQuestions) {
          const label = gemText(question.QuestionName).replace(/^<!--|-->$/g, '').trim().toLowerCase().replace(/[: ]+$/g, '');
          const value = gustoHtmlText(gemText(question.AnswerValue));
          if (!value || gemText(question.QuestionType).toLowerCase() === 'textarea') continue;
          if (['city', 'state', 'province', 'state/province', 'country'].includes(label)) locationValues[label] ||= value;
          else if (label.includes('location')) locationValues.location ||= value;
        }
        const structuredLocation = [
          locationValues.city,
          locationValues.state || locationValues.province || locationValues['state/province'],
          locationValues.country,
        ].filter(Boolean).join(', ');
        records[index] = {
          externalId: id,
          title: gustoHtmlText(gemText(posting.Title)) || title,
          company: source.name,
          location: structuredLocation || locationValues.location || field('city'),
          description: descriptionParts.join('\\n\\n') || title,
          url: publicUrl,
        };
        if (descriptionParts.length === 0) detailFailed = true;
      } catch {
        detailFailed = true;
        records[index] = {
          externalId: id,
          title,
          company: source.name,
          location: field('city'),
          description: title,
          url: publicUrl,
        };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(2, rows.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, records.filter(Boolean), {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
  return partial || detailFailed ? { vacancies, partial: true } : vacancies;
}

async function fetchERecruiterBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-f0-9]{32}$/i.test(board)) throw new Error('erecruiter: invalid config token');
  const target = new URL(source.targetUrl);
  if (
    target.protocol !== 'https:' ||
    target.hostname.toLowerCase() !== 'skk.erecruiter.pl' ||
    target.pathname !== '/GetHtml.ashx' ||
    target.searchParams.get('cfg') !== board ||
    target.searchParams.get('grid') !== 'rows'
  ) throw new Error('erecruiter: unexpected listing endpoint');

  const listingRows: Array<{ id: string; extId: string; regionId: string; comId: string; title: string; city: string }> = [];
  const seen = new Set<string>();
  let total = -1;
  let partial = false;
  const maxPages = 500;
  for (let page = 1; page <= maxPages; page++) {
    const pageUrl = new URL(target);
    pageUrl.searchParams.set('pn', String(page));
    const body = await withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) => {
      const response = await fetch(pageUrl.toString(), {
        headers: { ...FETCH_HEADERS, Accept: 'application/json, text/javascript, */*' },
        signal,
      });
      if (!response.ok) throw unreachableError(response);
      return response.text();
    });
    let jsonp = body.trim().replace(/;$/, '').trim();
    if (jsonp.startsWith('(') && jsonp.endsWith(')')) jsonp = jsonp.slice(1, -1);
    const envelope = objectRecord(JSON.parse(jsonp) as unknown);
    const fragment = gemText(envelope.htm);
    if (!fragment) {
      if (page === 1) return [];
      partial = true;
      break;
    }
    const rows = [...fragment.matchAll(/<tr\b([^>]*)>([\s\S]*?)<\/tr>/gi)];
    let added = 0;
    for (const match of rows) {
      const attrs = Object.fromEntries(
        [...(match[1] ?? '').matchAll(/([a-z][a-z0-9_-]*)\s*=\s*["']([^"']*)["']/gi)]
          .map((item) => [(item[1] ?? '').toLowerCase(), item[2] ?? '']),
      );
      if (String(attrs.skkresult ?? '').toLowerCase() !== 'offer') {
        const declared = Number(attrs.tr);
        if (Number.isInteger(declared) && declared >= 0) total = declared;
        continue;
      }
      const id = String(attrs.offerid ?? '').trim();
      if (!id || seen.has(id)) continue;
      const cells = [...(match[2] ?? '').matchAll(/<td\b([^>]*)>([\s\S]*?)<\/td>/gi)];
      const titleCell = cells.find((cell) => /\bskk_positionName\b/i.test(String((/class\s*=\s*["']([^"']*)["']/i.exec(cell[1] ?? '') ?? [])[1] ?? '')));
      const title = gustoHtmlText(titleCell?.[2] ?? cells[0]?.[2] ?? '');
      const city = gustoHtmlText(cells[cells.length - 1]?.[2] ?? '');
      if (!title) {
        partial = true;
        continue;
      }
      seen.add(id);
      listingRows.push({
        id,
        extId: String(attrs.externaljobofferid ?? ''),
        regionId: String(attrs.externaljobofferregionid ?? ''),
        comId: String(attrs.comid ?? ''),
        title,
        city,
      });
      added += 1;
    }
    if (total >= 0 && seen.size >= total) break;
    if (rows.length === 0 || (rows.length > 0 && added === 0)) {
      if (total < 0 || seen.size < total) partial = true;
      break;
    }
    if (page === maxPages) partial = true;
  }
  if (total >= 0 && seen.size < total) partial = true;

  let detailFailed = false;
  let newDetailCount = 0;
  const records: unknown[] = new Array(listingRows.length);
  let cursor = 0;
  const detailBudget = 500;
  const detailWorker = async () => {
    while (cursor < listingRows.length) {
      const index = cursor++;
      const row = listingRows[index]!;
      const externalId = row.id;
      const detailUrl = 'https://skk.erecruiter.pl/Offer.aspx?' + new URLSearchParams({
        oid: row.id,
        cfg: board,
        ejoId: row.extId,
        ejorId: row.regionId,
        comId: row.comId,
      }).toString();
      const known = deps.getKnownVacancy?.(externalId);
      if (known?.description) {
        records[index] = {
          externalId,
          title: known.title || row.title,
          company: known.company || source.name,
          location: known.location || row.city,
          description: known.description,
          url: detailUrl,
          datePosted: known.publishedAt,
        };
        continue;
      }
      if (newDetailCount >= detailBudget) {
        partial = true;
        records[index] = {
          externalId,
          title: row.title,
          company: source.name,
          location: row.city,
          description: row.title,
          url: detailUrl,
        };
        continue;
      }
      newDetailCount += 1;
      try {
        const html = await fetchAtsHtmlPage(detailUrl, deps);
        const title = /<[^>]*\bid=["']JobTitle["'][^>]*>([\s\S]*?)<\/[^>]+>/i.exec(html)?.[1] ?? row.title;
        const workplace = /<[^>]*\bid=["']WorkPlace["'][^>]*>([\s\S]*?)<\/[^>]+>/i.exec(html)?.[1] ?? '';
        const location = gustoHtmlText(workplace.replace(/^[^:]+:\s*/, '')) || row.city;
        const containerOpening = /<([a-z0-9]+)\b(?=[^>]*\bid=["']offCont["'])[^>]*>/i.exec(html);
        const container = containerOpening
          ? elementInnerHtml(html, containerOpening[1]!, containerOpening)?.content ?? ''
          : '';
        const description = gustoHtmlText(container.replace(/<[^>]*\bid=["'](?:JobTitle|WorkPlace|Clause)["'][^>]*>[\s\S]*?<\/[^>]+>/gi, ''));
        const employer = /<meta\b[^>]*\bname=["']description["'][^>]*\bcontent=["']Praca w ([^":<]+):/i.exec(html)?.[1] ?? '';
        if (!description) detailFailed = true;
        records[index] = {
          externalId,
          title: gustoHtmlText(title) || row.title,
          company: gustoHtmlText(employer) || source.name,
          location,
          description: description || row.title,
          url: detailUrl,
        };
      } catch {
        detailFailed = true;
        records[index] = {
          externalId,
          title: row.title,
          company: source.name,
          location: row.city,
          description: row.title,
          url: detailUrl,
        };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, listingRows.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, records.filter(Boolean), {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
  return partial || detailFailed ? { vacancies, partial: true } : vacancies;
}

async function fetchSparkBoard(
  source: VacancySourceConfig,
  board: string,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(board)) throw new Error('spark: invalid workspace slug');
  const target = new URL(source.targetUrl);
  if (target.protocol !== 'https:' || target.hostname.toLowerCase() !== 'hub.spark.work' ||
      target.pathname !== '/api/jobOpenings') throw new Error('spark: unexpected listing endpoint');
  const postings: unknown[] = [];
  let pageCount: number | undefined;
  let partial = false;
  for (let page = 1; page <= 100; page++) {
    const pageUrl = new URL(target);
    pageUrl.searchParams.set('pageNumber', String(page));
    let payload: Record<string, unknown>;
    try {
      payload = await withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) => {
        const response = await fetch(pageUrl.toString(), {
          headers: { ...FETCH_HEADERS, Accept: 'application/json', 'X-workspace': board },
          signal,
        });
        if (!response.ok) throw unreachableError(response);
        return objectRecord(JSON.parse(await readAtsBody(response)) as unknown);
      });
    } catch (error) {
      if (page === 1) throw error;
      partial = true;
      break;
    }
    const items = payload.items;
    const pages = Number(payload.pageCount);
    if (!Array.isArray(items) || !Number.isInteger(pages) || pages < 1) {
      if (page === 1) throw new Error('spark: listing page metadata missing');
      partial = true;
      break;
    }
    if (pageCount !== undefined && pageCount !== pages) {
      partial = true;
      break;
    }
    pageCount = pages;
    postings.push(...items.filter((value) => Number(objectRecord(value).vacancyStatusId) === 20));
    if (page >= pages) break;
    if (items.length === 0 || page === 100) {
      partial = true;
      break;
    }
  }

  const records = postings.map((raw) => {
    const posting = objectRecord(raw);
    const idValue = posting.id;
    const id = typeof idValue === 'number' ? String(idValue) : gemText(idValue);
    const title = gemText(posting.name);
    const fields = objectRecord(posting.fields);
    const fieldValues = Object.values(fields).map(gemText).filter(Boolean);
    const description = fieldValues.filter((value) => value.includes('<')).sort((a, b) => b.length - a.length)[0] ?? '';
    const workplace = fieldValues.find((value) => /remote|hybrid|onsite|on-site/i.test(value)) ?? '';
    const slug = title.trim().replace(/\s+/g, '-');
    return {
      externalId: id,
      title,
      company: source.name,
      location: '',
      isRemote: /remote/i.test(workplace),
      description: description || title,
      url: 'https://' + board + '.spark.work/career/job/' + encodeURIComponent(id) + '/' + encodeURIComponent(slug),
      datePosted: gemText(posting.openDate),
    };
  }).filter((record) => record.externalId && record.title);
  const vacancies = normalizeJsonSource(source.id, records, {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
  return partial ? { vacancies, partial: true } : vacancies;
}

let highermeRequestTail: Promise<void> = Promise.resolve();
let highermeNextAt = 0;
async function paceHighermeRequest(deps: MultiSourceFetcherDeps): Promise<void> {
  const next = highermeRequestTail.then(async () => {
    const wait = Math.max(0, highermeNextAt - Date.now());
    if (wait > 0) await (deps.sleep ?? defaultSleep)(wait);
    highermeNextAt = Date.now() + 30_000;
  });
  highermeRequestTail = next.catch(() => {});
  await next;
}

let velorahrRequestTail: Promise<void> = Promise.resolve();
let velorahrNextAt = 0;
async function paceVelorahrRequest(deps: MultiSourceFetcherDeps): Promise<void> {
  const next = velorahrRequestTail.then(async () => {
    const wait = Math.max(0, velorahrNextAt - Date.now());
    if (wait > 0) await (deps.sleep ?? defaultSleep)(wait);
    velorahrNextAt = Date.now() + 1_000;
  });
  velorahrRequestTail = next.catch(() => {});
  await next;
}

async function fetchHighermeBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-f0-9]{13}$/i.test(board)) throw new Error('higherme: invalid brand id');
  const target = new URL(source.targetUrl);
  if (
    target.protocol !== 'https:' ||
    target.hostname.toLowerCase() !== 'api.higherme.com' ||
    target.pathname !== '/classic/jobs' ||
    target.searchParams.get('filters[brand.id]') !== board ||
    target.searchParams.get('limit') !== '100' ||
    target.searchParams.get('includes') !== 'location,location.brand'
  ) throw new Error('higherme: unexpected brand listing endpoint');

  const getJson = async (url: string): Promise<Record<string, unknown>> => {
    await paceHighermeRequest(deps);
    return withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) => {
      const response = await fetch(url, {
        headers: { ...FETCH_HEADERS, Accept: 'application/json' },
        signal,
      });
      if (!response.ok) throw unreachableError(response);
      return objectRecord(JSON.parse(await readAtsBody(response)) as unknown);
    });
  };

  let declaredTotal: number | undefined;
  let declaredLastPage: number | undefined;
  let partial = false;
  const postings: unknown[] = [];
  const maxPages = 50;
  for (let page = 1; page <= maxPages; page++) {
    const pageUrl = new URL(target);
    pageUrl.searchParams.set('page', String(page));
    let payload: Record<string, unknown>;
    try {
      payload = await getJson(pageUrl.toString());
    } catch (error) {
      if (page === 1) throw error;
      partial = true;
      break;
    }
    const meta = objectRecord(payload.meta);
    const total = Number(meta.total);
    const lastPage = Number(meta.last_page);
    if (!Array.isArray(payload.data) || !Number.isInteger(total) || total < 0 ||
        !Number.isInteger(lastPage) || lastPage < 1) {
      if (page === 1) throw new Error('higherme: listing metadata missing');
      partial = true;
      break;
    }
    if (declaredTotal === undefined) {
      declaredTotal = total;
      declaredLastPage = lastPage;
    } else if (declaredTotal !== total || declaredLastPage !== lastPage) {
      partial = true;
      break;
    }
    for (const raw of payload.data) {
      const posting = objectRecord(raw);
      const relations = objectRecord(posting.relations);
      const location = objectRecord(relations.location);
      const brand = objectRecord(objectRecord(location.relations).brand);
      if (String(brand.id ?? '') !== board) throw new Error('higherme: brand filter returned another brand');
    }
    postings.push(...payload.data);
    if (page >= lastPage) break;
    if (payload.data.length === 0) {
      partial = true;
      break;
    }
    if (page === maxPages) partial = true;
  }
  if (declaredTotal === undefined) throw new Error('higherme: listing total missing');
  if (declaredTotal === 0) {
    const brandUrl = 'https://api.higherme.com/classic/brands/' + encodeURIComponent(board);
    await getJson(brandUrl);
  }
  if (postings.length < declaredTotal) partial = true;
  const vacancies = normalizeJsonSource(source.id, postings, {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
  return partial ? { vacancies, partial: true } : vacancies;
}

async function fetchVelorahrBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[1-9][0-9]{0,8}$/.test(board)) throw new Error('velorahr: invalid career-site id');
  const base = 'https://api.velorahr.com/api/public/career-site/' + encodeURIComponent(board);
  const target = new URL(source.targetUrl);
  const query = new URLSearchParams({ filter: '{}', range: '[0,999]', sort: '["id","DESC"]' });
  const expected = base + '/offers?' + query.toString();
  if (target.protocol !== 'https:' || target.toString() !== expected) {
    throw new Error('velorahr: unexpected offers endpoint');
  }
  const getJson = async (url: string): Promise<Record<string, unknown>> => {
    await paceVelorahrRequest(deps);
    return withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) => {
      const response = await fetch(url, {
        headers: { ...FETCH_HEADERS, Accept: 'application/json' },
        signal,
      });
      if (!response.ok) throw unreachableError(response);
      return objectRecord(JSON.parse(await readAtsBody(response)) as unknown);
    });
  };
  const site = await getJson(base);
  if (!site.data || typeof site.data !== 'object') throw new Error('velorahr: career site missing');
  const siteData = objectRecord(site.data);
  const publicUrl = gemText(siteData.public_url);
  if (publicUrl) {
    try {
      const host = new URL(publicUrl).hostname.toLowerCase();
      if (host.startsWith('demo-') || host.includes('-demo-')) throw new Error('velorahr: demo site is not an employer board');
    } catch (error) {
      if (error instanceof Error && error.message.includes('demo site')) throw error;
    }
  }

  const listing = await getJson(target.toString());
  if (!Array.isArray(listing.data)) throw new Error('velorahr: offers listing missing');
  const vacancies = normalizeJsonSource(source.id, listing, {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
  return listing.data.length >= 1_000 ? { vacancies, partial: true } : vacancies;
}

async function fetchEmplyBoard(
  source: VacancySourceConfig,
  board: string,
): Promise<UnifiedVacancy[] | SourceReading> {
  const tenant = board.toLowerCase().trim();
  const host = tenant.includes('.') ? tenant : tenant + '.career.emply.com';
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(host)) throw new Error('emply: invalid tenant or careers host');
  const target = new URL(source.targetUrl);
  if (
    target.protocol !== 'https:' ||
    target.hostname.toLowerCase() !== host ||
    target.pathname !== '/api/integration/vacancy/get-page'
  ) throw new Error('emply: unexpected listing endpoint');

  const pageSize = 100;
  const maxPages = 100;
  let total: number | undefined;
  let offset = 0;
  let complete = false;
  let partial = false;
  const ids = new Set<string>();
  const records: unknown[] = [];
  for (let page = 0; page < maxPages; page += 1) {
    let response: Record<string, unknown>;
    try {
      response = await withRequestTimeout(JSON_SOURCE_TIMEOUT_MS, async (signal) => {
        const res = await fetch(target.toString(), {
          method: 'POST',
          headers: { ...FETCH_HEADERS, Accept: 'application/json', 'Content-Type': 'application/json' },
          body: JSON.stringify({ count: pageSize, offset, filters: [] }),
          signal,
        });
        if (!res.ok) throw unreachableError(res);
        return objectRecord(JSON.parse(await readAtsBody(res)) as unknown);
      });
    } catch (error: unknown) {
      if (page === 0) throw error;
      partial = true;
      break;
    }
    const batch = response.vacancies;
    const declared = Number(response.count);
    if (!Array.isArray(batch) || !Number.isFinite(declared) || declared < 0) {
      if (page === 0) throw new Error('emply: listing envelope missing vacancies or count');
      partial = true;
      break;
    }
    if (total === undefined) total = declared;
    else if (total !== declared) {
      partial = true;
      break;
    }
    if (batch.length === 0) {
      complete = offset === declared;
      if (!complete) partial = true;
      break;
    }
    for (const raw of batch) {
      const vacancy = objectRecord(raw);
      const id = gemText(vacancy.id);
      if (!id || ids.has(id)) {
        partial = true;
        continue;
      }
      ids.add(id);
      if (vacancy.talentPool === true) continue;

      const translations = Array.isArray(vacancy.translations)
        ? vacancy.translations.map(objectRecord)
        : [];
      const withContent = translations.filter((translation) => gemText(translation.content));
      const translation =
        withContent.find((item) => /^en(?:-|$)/i.test(gemText(item.languageKey))) ??
        withContent[0] ??
        translations[0] ??
        {};
      const title = gemText(translation.title) || gemText(vacancy.title);
      const shortId = gemText(vacancy.shortId);
      if (!title || !shortId) {
        partial = true;
        continue;
      }
      const language = gemText(translation.languageKey).split('-')[0].toLowerCase();
      const slug = gemText(vacancy.titleAsUrl) || 'ad';
      let url = 'https://' + host + '/ad/' + encodeURIComponent(slug) + '/' + encodeURIComponent(shortId);
      if (language) url += '/' + encodeURIComponent(language);
      const externalUrl = gemText(vacancy.externalCseAdLink);
      try {
        const candidate = new URL(externalUrl);
        if (candidate.protocol === 'https:') url = candidate.toString();
      } catch {
        // Use the canonical board URL.
      }
      records.push({
        externalId: shortId,
        title,
        company: source.name,
        location: gemText(vacancy.location) || undefined,
        remote: /remote/i.test(gemText(vacancy.location)),
        description: gustoHtmlText(gemText(translation.content)) || title,
        url,
        datePosted: gemText(vacancy.published) || undefined,
      });
    }
    offset += batch.length;
    if (offset >= declared) {
      complete = ids.size === declared;
      if (!complete) partial = true;
      break;
    }
    if (page === maxPages - 1) partial = true;
  }
  if (!complete) partial = true;
  const vacancies = normalizeJsonSource(source.id, records, {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
  return partial ? { vacancies, partial: true } : vacancies;
}

async function fetchEmploymentHeroBoard(
  source: VacancySourceConfig,
  board: string,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(board)) throw new Error('employmenthero: invalid organisation slug');
  const target = new URL(source.targetUrl);
  const expectedPath = '/ats/api/v1/career_page/organisations/' + encodeURIComponent(board) + '/jobs';
  if (
    target.protocol !== 'https:' ||
    target.hostname.toLowerCase() !== 'services.employmenthero.com' ||
    target.pathname !== expectedPath
  ) throw new Error('employmenthero: unexpected jobs endpoint');

  const pageSize = 50;
  const maxPages = 1_000;
  const records: unknown[] = [];
  const seen = new Set<string>();
  let total: number | undefined;
  let partial = false;
  let complete = false;
  for (let page = 1; page <= maxPages; page += 1) {
    const url = new URL(target);
    url.searchParams.set('page_index', String(page));
    url.searchParams.set('item_per_page', String(pageSize));
    let response: Record<string, unknown>;
    try {
      response = await withRequestTimeout(JSON_SOURCE_TIMEOUT_MS, async (signal) => {
        const res = await fetch(url.toString(), {
          headers: { ...FETCH_HEADERS, Accept: 'application/json' },
          signal,
        });
        if (!res.ok) throw unreachableError(res);
        return objectRecord(JSON.parse(await readAtsBody(res)) as unknown);
      });
    } catch (error: unknown) {
      if (page === 1) throw error;
      partial = true;
      break;
    }
    const data = objectRecord(response.data);
    const pageIndex = Number(data.page_index);
    const declaredTotal = Number(data.total_items);
    if (!Array.isArray(data.items) || pageIndex !== page || !Number.isFinite(declaredTotal) || declaredTotal < 0) {
      if (page === 1) throw new Error('employmenthero: invalid page envelope');
      partial = true;
      break;
    }
    if (total === undefined) total = declaredTotal;
    else if (total !== declaredTotal) {
      partial = true;
      break;
    }
    const items = data.items.map(objectRecord);
    for (const item of items) {
      const id = gemText(item.job_id);
      const slug = gemText(item.friendly_id);
      const title = gemText(item.title);
      const owner = gemText(item.organisation_friendly_id);
      if (!id || !slug || !title || owner !== board || seen.has(id)) {
        partial = true;
        continue;
      }
      seen.add(id);
      const company = gemText(item.organisation_name) || source.name;
      const workplace = gemText(item.workplace_type).toLowerCase();
      records.push({
        externalId: id,
        title,
        company,
        location: gemText(item.vendor_location_name) || undefined,
        remote: workplace.includes('remote'),
        description: gemText(item.description) || title,
        url: 'https://employmenthero.com/jobs/position/' + encodeURIComponent(slug) + '/',
        datePosted: gemText(item.created_at) || undefined,
      });
    }
    if (items.length === 0 && seen.size < declaredTotal) {
      partial = true;
      break;
    }
    if (seen.size >= declaredTotal) {
      complete = seen.size === declaredTotal;
      if (!complete) partial = true;
      break;
    }
    if (page === maxPages) partial = true;
  }
  if (!complete) partial = true;
  const vacancies = normalizeJsonSource(source.id, records, {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
  return partial ? { vacancies, partial: true } : vacancies;
}

async function fetchFirefishBoard(
  source: VacancySourceConfig,
  board: string,
): Promise<UnifiedVacancy[]> {
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(board)) throw new Error('firefish: invalid careers host');
  const target = new URL(source.targetUrl);
  if (
    target.protocol !== 'https:' ||
    target.hostname.toLowerCase() !== board.toLowerCase() ||
    target.pathname !== '/rss/adverts/latest.aspx'
  ) throw new Error('firefish: unexpected RSS URL');
  return fetchTextAtsBoard(source, target.toString(), 'application/rss+xml, application/xml, text/xml');
}

async function fetchApponeBoard(
  source: VacancySourceConfig,
  board: string,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9][a-z0-9_-]*$/i.test(board)) throw new Error('appone: invalid portal slug');
  const target = new URL(source.targetUrl);
  const expectedPath = '/api/portal/v1/companyjobposts/' + encodeURIComponent(board);
  if (target.protocol !== 'https:' || target.hostname.toLowerCase() !== 'jobs.appone.com' || target.pathname !== expectedPath) {
    throw new Error('appone: unexpected portal endpoint');
  }

  const getJson = async (url: string): Promise<Record<string, unknown>> => {
    return withRequestTimeout(JSON_SOURCE_TIMEOUT_MS, async (signal) => {
      const response = await fetch(url, {
        headers: { ...FETCH_HEADERS, Accept: 'application/json' },
        signal,
      });
      if (!response.ok) throw unreachableError(response);
      return objectRecord(JSON.parse(await readAtsBody(response)) as unknown);
    });
  };

  const listing = await getJson(target.toString());
  if (!Array.isArray(listing.jobPosts)) throw new Error('appone: jobPosts list missing');
  const items = listing.jobPosts.slice(0, 100);
  const partial = listing.jobPosts.length >= 100;
  let detailFailed = false;
  const records: unknown[] = new Array(items.length);
  let cursor = 0;
  const detailWorker = async () => {
    while (cursor < items.length) {
      const index = cursor++;
      const posting = objectRecord(items[index]);
      const id = gemText(posting.jobPostId);
      const title = gemText(posting.jobTitle);
      if (!id || !title) {
        detailFailed = true;
        continue;
      }
      let url = 'https://apply.appone.com/job/' + encodeURIComponent(id);
      const providedUrl = gemText(posting.jobPostUrl);
      try {
        const candidate = new URL(providedUrl);
        if (
          candidate.protocol === 'https:' &&
          candidate.hostname.toLowerCase() === 'apply.appone.com' &&
          candidate.pathname.startsWith('/job/')
        ) url = candidate.toString();
      } catch {
        // Keep the canonical AppOne posting URL.
      }

      let description = '';
      try {
        const detail = await getJson(
          'https://apply.appone.com/api/apply/v2/jobposting/' + encodeURIComponent(id),
        );
        description = gustoHtmlText(gemText(detail.description));
        if (!description) detailFailed = true;
      } catch {
        detailFailed = true;
      }
      const workplaceType = gemText(posting.workplaceType).toLowerCase();
      const jobType = gemText(posting.jobType).toLowerCase();
      const employmentType =
        jobType === 'full time' ? 'full_time'
          : jobType === 'part time' ? 'part_time'
            : jobType === 'internship' ? 'internship'
              : jobType === 'contract' || jobType === 'contractor' ? 'contract'
                : undefined;
      records[index] = {
        externalId: id,
        title,
        company: source.name,
        location: gemText(posting.location) || undefined,
        remote: /remote/.test(workplaceType),
        description: description || title,
        employmentType,
        url,
        datePosted: gemText(posting.datePosted) || undefined,
      };
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, items.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, records.filter(Boolean), {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
  return partial || detailFailed ? { vacancies, partial: true } : vacancies;
}

async function fetchQuickinBoard(
  source: VacancySourceConfig,
  board: string,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9][a-z0-9_-]*$/i.test(board)) throw new Error('quickin: invalid account slug');
  const target = new URL(source.targetUrl);
  const expectedPath = '/public/accounts/' + board;
  if (target.protocol !== 'https:' || target.hostname.toLowerCase() !== 'api.quickin.io' || target.pathname !== expectedPath) {
    throw new Error('quickin: unexpected account endpoint');
  }

  const getJson = async (url: string): Promise<Record<string, unknown>> => {
    return withRequestTimeout(JSON_SOURCE_TIMEOUT_MS, async (signal) => {
      const response = await fetch(url, {
        headers: { ...FETCH_HEADERS, Accept: 'application/json' },
        signal,
      });
      if (!response.ok) throw unreachableError(response);
      return objectRecord(JSON.parse(await readAtsBody(response)) as unknown);
    });
  };

  const account = await getJson(target.toString());
  const accountId = gemText(account._id);
  if (!accountId) throw new Error('quickin: public account id missing');
  const postings = new Map<string, Record<string, unknown>>();
  let partial = false;
  let completed = false;
  const maxPages = 200;
  const pageSize = 100;
  for (let page = 1; page <= maxPages; page += 1) {
    const url = 'https://api.quickin.io/public/' + encodeURIComponent(accountId) +
      '/jobs?page=' + String(page) + '&limit=' + String(pageSize);
    let response: Record<string, unknown>;
    try {
      response = await getJson(url);
    } catch (error: unknown) {
      if (page === 1) throw error;
      partial = true;
      break;
    }
    if (!Array.isArray(response.docs)) {
      if (page === 1) throw new Error('quickin: jobs page missing');
      partial = true;
      break;
    }
    const docs = response.docs.map(objectRecord);
    let added = 0;
    for (const posting of docs) {
      const id = gemText(posting._id);
      if (!id || postings.has(id)) continue;
      postings.set(id, posting);
      added += 1;
    }
    const reportedPages = Number(response.pages);
    if (Number.isFinite(reportedPages) && reportedPages > 0) {
      if (page >= reportedPages) {
        completed = true;
        break;
      }
      if (added === 0) {
        partial = true;
        break;
      }
    } else if (docs.length < pageSize) {
      completed = true;
      break;
    } else if (added === 0) {
      partial = true;
      break;
    }
    if (page === maxPages) partial = true;
  }
  if (!completed) partial = true;

  const records = [...postings.values()]
    .filter((posting) => gemText(posting.publicate) === 'published')
    .map((posting) => {
      const id = gemText(posting._id);
      const title = gemText(posting.title);
      const location = [
        gemText(posting.city),
        gemText(posting.region),
        gemText(posting.country),
      ].filter(Boolean).join(', ');
      const mode = gemText(posting.workplace_type).toLowerCase();
      const description = [
        gustoHtmlText(gemText(posting.description)),
        gustoHtmlText(gemText(posting.requirements)),
      ].filter(Boolean).join('\n\n');
      let url = 'https://jobs.quickin.io/' + encodeURIComponent(board) +
        '/jobs/' + encodeURIComponent(id);
      const providedUrl = gemText(posting.career_url);
      try {
        const candidate = new URL(providedUrl);
        if (candidate.protocol === 'https:' && candidate.hostname.toLowerCase() === 'jobs.quickin.io') {
          url = candidate.toString();
        }
      } catch {
        // Keep the canonical Quickin posting URL.
      }
      return {
        externalId: id,
        title,
        company: source.name,
        location: location || undefined,
        remote: mode === 'remote' || /remote/i.test(location),
        employmentType: undefined,
        description: description || title,
        url,
        datePosted: gemText(posting.created_at) || undefined,
      };
    })
    .filter((posting) => posting.externalId && posting.title);
  const vacancies = normalizeJsonSource(source.id, records, {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
  return partial ? { vacancies, partial: true } : vacancies;
}


async function fetchHomerunBoard(
  source: VacancySourceConfig,
  board: string,
): Promise<UnifiedVacancy[]> {
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(board)) throw new Error('homerun: invalid tenant slug');
  const target = new URL(source.targetUrl);
  const expectedPath = '/' + board;
  if (target.protocol !== 'https:' || target.hostname.toLowerCase() !== 'feed.homerun.co' || target.pathname !== expectedPath) {
    throw new Error('homerun: unexpected Atom feed URL');
  }
  const body = await withRequestTimeout(JSON_SOURCE_TIMEOUT_MS, async (signal) => {
    const response = await fetch(target.toString(), {
      headers: { ...FETCH_HEADERS, Accept: 'application/atom+xml, application/xml, text/xml' },
      signal,
    });
    if (!response.ok) throw unreachableError(response);
    return response.text();
  });
  return normalizeJsonSource(source.id, body, {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
}

async function fetchPeopleforceBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(board)) throw new Error('peopleforce: invalid tenant slug');
  const host = board.toLowerCase() + '.peopleforce.io';
  const base = new URL('https://' + host + '/careers');
  const target = new URL(source.targetUrl);
  if (target.protocol !== 'https:' || target.hostname.toLowerCase() !== host || target.pathname !== '/careers') {
    throw new Error('peopleforce: unexpected careers URL');
  }

  const links = new Map<string, PeopleForceListingLink>();
  let partial = false;
  let complete = false;
  for (let page = 1; page <= PEOPLEFORCE_MAX_PAGES; page += 1) {
    const pageUrl = new URL(target);
    pageUrl.searchParams.set('page', String(page));
    let html: string;
    try {
      html = await fetchAtsHtmlPage(pageUrl.toString(), deps);
    } catch (error: unknown) {
      if (page === 1) throw error;
      partial = true;
      break;
    }
    const pageLinks = peopleforceListingLinks(html, base);
    for (const link of pageLinks) {
      if (!links.has(link.id)) links.set(link.id, link);
    }
    if (links.size >= PEOPLEFORCE_MAX_JOBS) {
      partial = true;
      break;
    }
    if (pageLinks.length === 0 || !peopleforceHasPageAfter(html, page)) {
      complete = true;
      break;
    }
    if (page === PEOPLEFORCE_MAX_PAGES) partial = true;
  }
  if (!complete) partial = true;

  const items = [...links.values()].slice(0, PEOPLEFORCE_MAX_JOBS);
  const records: unknown[] = new Array(items.length);
  let detailFailed = false;
  let cursor = 0;
  const detailWorker = async () => {
    while (cursor < items.length) {
      const index = cursor++;
      const link = items[index]!;
      try {
        const html = await fetchAtsHtmlPage(link.url, deps);
        const structured = readJsonLdPostings(html)[0];
        const location = structured?.location || peopleforceDetailField(html, 'Location');
        const workType = peopleforceDetailField(html, 'Work type');
        const title = structured?.title || link.title;
        if (!title) {
          detailFailed = true;
          continue;
        }
        records[index] = {
          externalId: link.id,
          title,
          company: structured?.company || source.name,
          location: location || undefined,
          remote: structured?.remote === true || /remote/i.test(location),
          description: structured?.description || peopleforceDescription(html) || title,
          employmentType: peopleforceEmploymentType(workType),
          url: link.url,
          datePosted: structured?.datePosted,
        };
      } catch {
        detailFailed = true;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(2, items.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, records.filter(Boolean), {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: source.targetUrl,
  });
  return partial || detailFailed ? { vacancies, partial: true } : vacancies;
}

async function fetchPageupBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[0-9]+$/.test(board)) throw new Error('pageup: board must be an institution id');
  const custom = board === '1023';
  const base = custom
    ? new URL('https://jobs.northmemorial.com/nmh/en-us/search/?page-items=1000')
    : new URL('https://careers.pageuppeople.com/' + board + '/cw/en/search/?page-items=1000');
  const target = new URL(source.targetUrl);
  if (target.protocol !== 'https:' || target.origin !== base.origin || target.pathname !== base.pathname) {
    throw new Error('pageup: unexpected public search URL');
  }
  const header = { 'X-Requested-With': 'XMLHttpRequest' };
  const response = await fetchJsonPayload({ url: source.targetUrl, headers: header }, deps.fetchWithStealth);
  const envelope = objectRecord(response.payload);
  const fragment = gupyText(envelope.results);
  const links = pageupListingLinks(fragment, base);
  const stated = Number(envelope.count);
  let partial = !Number.isFinite(stated) || stated < 0;
  if (Number.isFinite(stated) && stated >= 0 && links.length !== stated) partial = true;
  if (board === '1023' && partial) throw new Error('pageup: custom board omitted a complete count');

  const records = new Map<string, Record<string, unknown>>();
  const unknown: AtsHtmlBoardLink[] = [];
  const alwaysDetail = board === '889' || board === '1023';
  for (const link of links) {
    const known = deps.getKnownVacancy?.(source.id + ':' + link.id);
    const description =
      known?.fullDescription ||
      (known?.description && known.description !== known.title ? known.description : '');
    if (known && description && !alwaysDetail) {
      records.set(link.id, {
        externalId: link.id,
        title: known.title,
        company: source.name,
        location: known.location,
        remote: known.isRemote ?? false,
        description,
        url: known.url || link.url,
        datePosted: known.publishedAt,
      });
    } else {
      unknown.push(link);
    }
  }
  for (let index = unknown.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    [unknown[index], unknown[swap]] = [unknown[swap]!, unknown[index]!];
  }
  const selected = unknown.slice(0, 150);
  if (selected.length < unknown.length) partial = true;

  let detailFailed = false;
  let cursor = 0;
  const detailWorker = async () => {
    while (cursor < selected.length) {
      const index = cursor++;
      const link = selected[index]!;
      const snippet = link.title ?? '';
      try {
        const result = await fetchJsonPayload({
          url: link.url,
          headers: header,
        }, deps.fetchWithStealth);
        const detail = gupyText(objectRecord(result.payload).results);
        const description = talentsoftElementHtml(detail, 'job-details');
        if (!description) {
          detailFailed = true;
          if (snippet) records.set(link.id, {
            externalId: link.id, title: snippet, company: source.name, description: snippet, url: link.url,
          });
          continue;
        }
        records.set(link.id, {
          externalId: link.id,
          title: snippet || avatureMetaValue(detail, 'og:title') || link.id,
          company: source.name,
          description,
          url: link.url,
        });
      } catch {
        detailFailed = true;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(2, selected.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, [...records.values()], {
    observedAt: response.observedAt,
    sourceName: source.name,
    sourceUrl: source.targetUrl,
  });
  return partial || detailFailed ? { vacancies, partial: true } : vacancies;
}

async function fetchHibobBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[]> {
  if (!/^[a-z0-9-]+$/i.test(board)) throw new Error('hibob: invalid tenant slug');
  const host = board.toLowerCase() + '.careers.hibob.com';
  const apiUrl = 'https://' + host + '/api/job-ad';
  const target = new URL(source.targetUrl);
  if (target.protocol !== 'https:' || target.hostname.toLowerCase() !== host || target.pathname !== '/api/job-ad') {
    throw new Error('hibob: unexpected public API URL');
  }
  const result = await fetchJsonPayload({
    url: apiUrl,
    headers: { Referer: 'https://' + host + '/jobs' },
  }, deps.fetchWithStealth);
  const payload = objectRecord(result.payload);
  const rows = Array.isArray(payload.jobAdDetails) ? payload.jobAdDetails : [];
  const records: unknown[] = [];
  for (const raw of rows) {
    const job = objectRecord(raw);
    const id = gupyText(job.id);
    const title = gupyText(job.title);
    if (!id || !title) continue;
    const sections = [
      gupyText(job.description),
      gupyText(job.responsibilities) ? '<h3>Responsibilities</h3>' + gupyText(job.responsibilities) : '',
      gupyText(job.requirements) ? '<h3>Requirements</h3>' + gupyText(job.requirements) : '',
      gupyText(job.benefits) ? '<h3>Benefits</h3>' + gupyText(job.benefits) : '',
    ].filter(Boolean);
    const location = [gupyText(job.site), gupyText(job.country)].filter(Boolean).join(', ');
    const workspaceType = gupyText(job.workspaceType);
    records.push({
      externalId: id,
      identifier: id,
      title,
      company: source.name,
      location,
      remote: /remote/i.test(workspaceType),
      description: sections.join('\n'),
      url: 'https://' + host + '/jobs/' + encodeURIComponent(id),
      datePosted: gupyText(job.publishedAt),
    });
  }
  return normalizeJsonSource(source.id, records, {
    observedAt: result.observedAt,
    sourceName: source.name,
    sourceUrl: apiUrl,
  });
}

async function fetchAtsHtmlPage(url: string, deps: MultiSourceFetcherDeps): Promise<string> {
  const headers = { ...FETCH_HEADERS, Accept: 'text/html,application/xhtml+xml' };
  return withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) => {
    const response = await fetch(url, { headers, signal });
    if (response.ok) return response.text();
    const errorBody = await response.clone().text().catch(() => '');
    if (isCloudflareChallenge(response.status, errorBody)) {
      const fallback = await (deps.fetchWithStealth ?? fetchWithStealthFallback)(url, { headers });
      if (fallback.status >= 200 && fallback.status < 300) return fallback.body;
    }
    throw unreachableError(response);
  });
}

interface RecruiterFlowListingItem {
  readonly externalId: string;
  readonly title: string;
  readonly applyLink: string;
  readonly location: string;
  readonly remoteType: string;
  readonly datePosted: string;
}

function recruiterflowText(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return '';
}

function recruiterflowListing(html: string): { items: RecruiterFlowListingItem[]; partial: boolean } {
  const assignment = /window\.jobsList\s*=\s*/.exec(html);
  if (!assignment) throw new Error('recruiterflow: window.jobsList missing');
  const start = assignment.index + assignment[0].length;
  if (html[start] !== '{') throw new Error('recruiterflow: window.jobsList is not an object');

  let depth = 0;
  let inString = false;
  let escaped = false;
  let end = -1;
  for (let index = start; index < html.length; index += 1) {
    const character = html[index]!;
    if (inString) {
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === '"') inString = false;
      continue;
    }
    if (character === '"') inString = true;
    else if (character === '{') depth += 1;
    else if (character === '}') {
      depth -= 1;
      if (depth === 0) {
        end = index;
        break;
      }
    }
  }
  if (end < 0) throw new Error('recruiterflow: incomplete window.jobsList object');

  let payload: unknown;
  try {
    payload = JSON.parse(html.slice(start, end + 1));
  } catch {
    throw new Error('recruiterflow: invalid window.jobsList JSON');
  }
  const departments = objectRecord(payload).department;
  if (!Array.isArray(departments)) throw new Error('recruiterflow: department listing missing');

  const items: RecruiterFlowListingItem[] = [];
  let partial = false;
  for (const group of departments) {
    if (!Array.isArray(group) || !Array.isArray(group[1])) {
      partial = true;
      continue;
    }
    for (const raw of group[1]) {
      const row = objectRecord(raw);
      const externalId = recruiterflowText(row.job_id);
      const title = recruiterflowText(row.job_name);
      const applyLink = recruiterflowText(row.apply_link);
      if (!externalId || !title || !applyLink) {
        partial = true;
        continue;
      }
      items.push({
        externalId,
        title,
        applyLink,
        location: recruiterflowText(row.details),
        remoteType: recruiterflowText(row.remote_type),
        datePosted: recruiterflowText(row.last_opened),
      });
    }
  }
  return { items, partial };
}

async function fetchRecruiterflowBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(board)) throw new Error('recruiterflow: invalid board slug');
  const listingUrl = new URL(source.targetUrl);
  if (
    listingUrl.protocol !== 'https:' ||
    listingUrl.hostname !== 'recruiterflow.com' ||
    listingUrl.pathname !== `/${encodeURIComponent(board)}/jobs`
  ) {
    throw new Error('recruiterflow: unexpected board URL');
  }

  await paceRecruiterflowRequest(deps);
  const listingHtml = await fetchAtsHtmlPage(listingUrl.toString(), deps);
  const listing = recruiterflowListing(listingHtml);
  const records: unknown[] = new Array(listing.items.length);
  let partial = listing.partial;
  let cursor = 0;
  const detailWorker = async () => {
    while (cursor < listing.items.length) {
      const index = cursor++;
      const item = listing.items[index]!;
      let detailUrl: URL;
      try {
        detailUrl = new URL(item.applyLink, listingUrl.origin);
      } catch {
        partial = true;
        continue;
      }
      if (detailUrl.protocol !== 'https:' || detailUrl.hostname !== 'recruiterflow.com') {
        partial = true;
        continue;
      }

      let posting = undefined as ReturnType<typeof readJsonLdPostings>[number] | undefined;
      try {
        await paceRecruiterflowRequest(deps);
        posting = readJsonLdPostings(await fetchAtsHtmlPage(detailUrl.toString(), deps))[0];
      } catch {
        partial = true;
      }
      if (!posting?.title) partial = true;
      records[index] = {
        externalId: item.externalId,
        identifier: item.externalId,
        title: posting?.title || item.title,
        company: source.name,
        description: posting?.description || '',
        location: item.location || posting?.location || '',
        remote: posting?.remote === true || /remote/i.test(`${item.remoteType} ${item.location}`),
        url: detailUrl.toString(),
        datePosted: posting?.datePosted || item.datePosted,
      };
    }
  };
  await Promise.all(Array.from({ length: Math.min(2, listing.items.length) }, () => detailWorker()));

  const vacancies = normalizeJsonSource(source.id, records.filter(Boolean), {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: source.targetUrl,
  });
  return partial ? { vacancies, partial: true } : vacancies;
}

async function fetchCovetoBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^k\d{3,7}$/i.test(board)) throw new Error('coveto: invalid customer board');
  const feedUrl = 'https://' + board.toLowerCase() + '.coveto.de/public/rss/';
  const target = new URL(source.targetUrl);
  if (
    target.protocol !== 'https:' ||
    target.hostname !== board.toLowerCase() + '.coveto.de' ||
    target.pathname !== '/public/rss/'
  ) {
    throw new Error('coveto: unexpected RSS URL');
  }

  await paceCovetoRequest(deps);
  const headers = { ...FETCH_HEADERS, Accept: 'application/rss+xml, application/xml, text/xml' };
  const body = await withRequestTimeout(JSON_SOURCE_TIMEOUT_MS, async (signal) => {
    const response = await fetch(feedUrl, { headers, signal });
    if (response.ok) return response.text();
    const errorBody = await response.clone().text().catch(() => '');
    if (isCloudflareChallenge(response.status, errorBody)) {
      const fallback = await (deps.fetchWithStealth ?? fetchWithStealthFallback)(feedUrl, { headers });
      if (fallback.status >= 200 && fallback.status < 300) return fallback.body;
    }
    throw unreachableError(response);
  });
  const channel = /<channel(?:\s[^>]*)?>([\s\S]*?)<\/channel\s*>/i.exec(body)?.[1];
  if (!channel) throw new Error('coveto: RSS channel missing');

  const items = [...channel.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item\s*>/gi)];
  const expected = items.filter((match) => {
    const rawTitle = /<title(?:\s[^>]*)?>([\s\S]*?)<\/title\s*>/i.exec(match[1] ?? '')?.[1] ?? '';
    return !/initiativ/i.test(rawTitle);
  }).length;
  const vacancies = normalizeJsonSource(source.id, body, {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: feedUrl,
  });
  return vacancies.length === expected ? vacancies : { vacancies, partial: true };
}

let eightfoldNextRequestAt = 0;
let eightfoldRequestQueue = Promise.resolve();

async function paceEightfoldRequest(deps: MultiSourceFetcherDeps): Promise<void> {
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? defaultSleep;
  const queued = eightfoldRequestQueue.then(async () => {
    const delay = Math.max(0, eightfoldNextRequestAt - now());
    if (delay > 0) await sleep(delay);
    eightfoldNextRequestAt = now() + 1_000;
  });
  eightfoldRequestQueue = queued.then(() => undefined, () => undefined);
  await queued;
}

async function fetchEightfoldJson(
  url: string,
  deps: MultiSourceFetcherDeps,
): Promise<{ payload: unknown; observedAt: string }> {
  let lastError: unknown;
  const sleep = deps.sleep ?? defaultSleep;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    await paceEightfoldRequest(deps);
    try {
      return await fetchJsonPayload({ url }, deps.fetchWithStealth);
    } catch (error: unknown) {
      lastError = error;
      const message = error instanceof Error ? error.message : String(error);
      if (!/\b(?:403|429)\b/.test(message) || attempt === 5) throw error;
      await sleep(Math.min(60_000, 1_000 * (2 ** attempt)));
    }
  }
  throw lastError instanceof Error ? lastError : new Error('eightfold: request failed');
}

async function fetchEightfoldBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  const [host, domain, ...extra] = board.split('/');
  if (
    !host ||
    !domain ||
    extra.length > 0 ||
    !/^[a-z0-9.-]+$/i.test(host) ||
    !/^[a-z0-9.-]+$/i.test(domain)
  ) {
    throw new Error('eightfold: board must be <career host>/<tenant domain>');
  }
  const target = new URL(source.targetUrl);
  if (
    target.protocol !== 'https:' ||
    target.hostname !== host.toLowerCase() ||
    target.pathname !== '/api/pcsx/search' ||
    target.searchParams.get('domain')?.toLowerCase() !== domain.toLowerCase()
  ) {
    throw new Error('eightfold: unexpected API URL');
  }

  type Generation = 'pcsx' | 'v2';
  const collect = async (generation: Generation): Promise<{ positions: unknown[]; total: number; partial: boolean }> => {
    const endpoint = generation === 'pcsx' ? '/api/pcsx/search' : '/api/apply/v2/jobs';
    const positions: unknown[] = [];
    let total = -1;
    let partial = false;
    const maxPages = 10_000;

    for (let page = 0; page < maxPages; page += 1) {
      const url = new URL(endpoint, 'https://' + host);
      url.searchParams.set('domain', domain);
      url.searchParams.set('query', '');
      url.searchParams.set('start', String(positions.length));
      url.searchParams.set('num', '10');
      url.searchParams.set('sort_by', 'relevance');
      const result = await fetchEightfoldJson(url.toString(), deps);
      const root = objectRecord(result.payload);
      const data = objectRecord(root.data);
      const rows = generation === 'pcsx'
        ? (Array.isArray(data.positions) ? data.positions : [])
        : (Array.isArray(root.positions) ? root.positions : []);
      const countValue = generation === 'pcsx' ? data.count : root.count;
      const count = Number(countValue);
      if (!Number.isFinite(count) || count < 0) {
        throw new Error('eightfold: listing omitted total count');
      }
      if (total < 0) total = count;
      positions.push(...rows);
      if (rows.length === 0) {
        partial = positions.length < total;
        break;
      }
      if (positions.length >= total) break;
      if (page === maxPages - 1) partial = true;
    }
    if (positions.length < total) partial = true;
    return { positions, total, partial };
  };

  let listing: { positions: unknown[]; total: number; partial: boolean };
  try {
    listing = await collect('pcsx');
  } catch {
    listing = await collect('v2');
  }

  const unique = new Map<string, Record<string, unknown>>();
  let partial = listing.partial;
  for (const raw of listing.positions) {
    const item = objectRecord(raw);
    const id = gupyText(item.id);
    const title = gupyText(item.name);
    if (!id || !title) {
      partial = true;
      continue;
    }
    unique.set(id, item);
  }
  if (unique.size < listing.total) partial = true;

  const knownRecords = new Map<string, Record<string, unknown>>();
  const unknown: Array<{ id: string; item: Record<string, unknown>; title: string; location: string; remote: boolean; datePosted: string; url: string }> = [];
  for (const [id, item] of unique) {
    const locationList = Array.isArray(item.locations)
      ? item.locations.map((value) => gupyText(value)).filter(Boolean)
      : [];
    const location = locationList.join('; ') || gupyText(item.location);
    const workLocation = gupyText(item.workLocationOption) || gupyText(item.work_location_option);
    const timestamp = Number(item.postedTs) || Number(item.t_create);
    const datePosted = Number.isFinite(timestamp) && timestamp > 0
      ? new Date(timestamp * 1_000).toISOString()
      : '';
    const canonical = gupyText(item.canonicalPositionUrl);
    const url = /^https?:\/\//i.test(canonical)
      ? canonical
      : 'https://' + host + '/careers/job/' + encodeURIComponent(id);
    const remote = /remote/i.test(workLocation + ' ' + location);
    const title = gupyText(item.name);
    const known = deps.getKnownVacancy?.(source.id + ':' + id);
    const knownDescription =
      known?.fullDescription ||
      (known?.description && known.description !== known.title ? known.description : '');
    if (known && knownDescription) {
      knownRecords.set(id, {
        externalId: id,
        identifier: id,
        title: known.title || title,
        company: source.name,
        location: known.location || location,
        remote: known.isRemote ?? remote,
        description: knownDescription,
        url,
        datePosted: known.publishedAt || datePosted,
      });
    } else {
      unknown.push({ id, item, title, location, remote, datePosted, url });
    }
  }

  for (let index = unknown.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    [unknown[index], unknown[swap]] = [unknown[swap]!, unknown[index]!];
  }
  const maxNewDetails = 200;
  const selected = unknown.slice(0, maxNewDetails);
  if (selected.length < unknown.length) partial = true;

  let detailFailed = false;
  let cursor = 0;
  const detailWorker = async () => {
    while (cursor < selected.length) {
      const index = cursor++;
      const item = selected[index]!;
      const detailUrl = new URL('/api/apply/v2/jobs/' + encodeURIComponent(item.id), 'https://' + host);
      detailUrl.searchParams.set('domain', domain);
      let description = '';
      let canonical = '';
      try {
        const result = await fetchEightfoldJson(detailUrl.toString(), deps);
        const detail = objectRecord(result.payload);
        description = gupyText(detail.job_description) || gupyText(detail.jobDescription);
        canonical = gupyText(detail.canonicalPositionUrl);
        if (!description) detailFailed = true;
      } catch {
        detailFailed = true;
      }
      knownRecords.set(item.id, {
        externalId: item.id,
        identifier: item.id,
        title: item.title,
        company: source.name,
        location: item.location,
        remote: item.remote,
        description: description || item.title,
        url: /^https?:\/\//i.test(canonical) ? canonical : item.url,
        datePosted: item.datePosted,
      });
    }
  };
  await Promise.all(Array.from({ length: Math.min(2, selected.length) }, () => detailWorker()));

  const vacancies = normalizeJsonSource(source.id, [...knownRecords.values()], {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: source.targetUrl,
  });
  return partial || detailFailed ? { vacancies, partial: true } : vacancies;
}

const DIGITALRECRUITERS_LOCALES: Readonly<Record<string, string>> = {
  cs: 'cs_CZ', da: 'da_DK', de_CH: 'de_CH', de: 'de_DE', en: 'en_GB', es: 'es_ES',
  it_CH: 'it_CH', it: 'it_IT', ja: 'ja_JP', ko: 'ko_KR', fr_CA: 'fr_CA', fr_CH: 'fr_CH',
  fr: 'fr_FR', nl: 'nl_BE', nl_NL: 'nl_NL', pl: 'pl_PL', pt: 'pt_PT', pt_BR: 'pt_BR',
  ro: 'ro_RO', sv: 'sv_SE', tr: 'tr_TR', zh_CN: 'zh_CN', zh_HK: 'zh_HK',
};

let digitalRecruitersNextRequestAt = 0;
let digitalRecruitersRequestQueue = Promise.resolve();

async function paceDigitalRecruitersRequest(deps: MultiSourceFetcherDeps): Promise<void> {
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? defaultSleep;
  const queued = digitalRecruitersRequestQueue.then(async () => {
    const delay = Math.max(0, digitalRecruitersNextRequestAt - now());
    if (delay > 0) await sleep(delay);
    digitalRecruitersNextRequestAt = now() + 1_000;
  });
  digitalRecruitersRequestQueue = queued.then(() => undefined, () => undefined);
  await queued;
}

async function fetchDigitalRecruitersJson(
  request: { url: string; method?: 'GET' | 'POST'; body?: unknown },
  deps: MultiSourceFetcherDeps,
): Promise<{ payload: unknown; observedAt: string }> {
  await paceDigitalRecruitersRequest(deps);
  return fetchJsonPayload(request, deps.fetchWithStealth);
}

function digitalRecruitersLocale(code: string): string {
  const normalized = code.trim().replace(/-/g, '_');
  return DIGITALRECRUITERS_LOCALES[normalized] ??
    DIGITALRECRUITERS_LOCALES[normalized.slice(0, 2)] ??
    normalized;
}

async function fetchDigitalRecruitersBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i.test(board)) {
    throw new Error('digitalrecruiters: board must be the employer careers-site host');
  }
  const siteUrl = 'https://api.digitalrecruiters.com/careers/v1/careers-sites/' + encodeURIComponent(board);
  const target = new URL(source.targetUrl);
  if (
    target.protocol !== 'https:' ||
    target.hostname !== 'api.digitalrecruiters.com' ||
    target.pathname !== '/careers/v1/careers-sites/' + board
  ) {
    throw new Error('digitalrecruiters: unexpected public API URL');
  }

  const siteResult = await fetchDigitalRecruitersJson({ url: siteUrl }, deps);
  const siteRoot = objectRecord(siteResult.payload);
  const site = objectRecord(siteRoot.data ?? siteRoot);
  const localeData = objectRecord(site.default_locale ?? site.defaultLocale);
  const pathLocale = gupyText(localeData.iso_code ?? localeData.isoCode);
  if (site.is_online !== true && site.isOnline !== true) throw new Error('digitalrecruiters: site is offline');
  if (site.is_internal === true || site.isInternal === true) throw new Error('digitalrecruiters: internal mobility site');
  if (!pathLocale) throw new Error('digitalrecruiters: site omitted its locale');
  const locale = digitalRecruitersLocale(pathLocale);

  const items: unknown[] = [];
  let total = -1;
  let observedAt = siteResult.observedAt;
  let listingPartial = false;
  const maxPages = 50;
  for (let page = 1; page <= maxPages; page += 1) {
    const url = new URL('https://api.digitalrecruiters.com/public/v1/careers-site/job-ads');
    url.searchParams.set('domainName', board);
    url.searchParams.set('locale', locale);
    url.searchParams.set('limit', '1000');
    url.searchParams.set('page', String(page));
    let result: { payload: unknown; observedAt: string };
    try {
      result = await fetchDigitalRecruitersJson({
        url: url.toString(),
        method: 'POST',
        body: { filters: {} },
      }, deps);
    } catch (error: unknown) {
      if (page === 1) throw error;
      listingPartial = true;
      break;
    }
    observedAt = result.observedAt;
    const root = objectRecord(result.payload);
    const response = objectRecord(root.data ?? root);
    const pageItems = Array.isArray(response.items) ? response.items : [];
    const count = Number(response.count);
    if (!Number.isFinite(count) || count < 0) throw new Error('digitalrecruiters: listing omitted count');
    total = count;
    items.push(...pageItems);
    if (items.length >= total || pageItems.length === 0) {
      if (items.length !== total) listingPartial = true;
      break;
    }
    if (page === maxPages) listingPartial = true;
  }
  if (total < 0) throw new Error('digitalrecruiters: no listing page was read');
  if (items.length !== total) listingPartial = true;

  const unique = new Map<string, { id: string; item: Record<string, unknown>; title: string; location: string; url: string; shell: boolean }>();
  for (const raw of items) {
    const item = objectRecord(raw);
    const careerDomain = gupyText(item.career_domain ?? item.careerDomain);
    if (!careerDomain || careerDomain.toLowerCase() !== board.toLowerCase()) {
      if (!careerDomain) listingPartial = true;
      continue;
    }
    const idValue = Number(item.job_ad_id ?? item.jobAdId);
    if (!Number.isSafeInteger(idValue) || idValue <= 0) {
      listingPartial = true;
      continue;
    }
    const id = String(idValue);
    if (unique.has(id)) continue;
    const title = gupyText(item.title);
    const rawSlug = gupyText(item.url);
    const slugValid = /^[0-9]+(?:-[^/?#\s]*)?$/.test(rawSlug);
    const url = slugValid
      ? 'https://' + board + '/' + encodeURIComponent(pathLocale) + '/annonce/' + rawSlug
      : 'https://' + board + '/' + encodeURIComponent(pathLocale) + '/annonces';
    if (!title) {
      listingPartial = true;
      continue;
    }
    unique.set(id, { id, item, title, location: gupyText(item.location), url, shell: !slugValid });
  }

  const records = new Map<string, Record<string, unknown>>();
  const unknown: Array<{ id: string; item: Record<string, unknown>; title: string; location: string; url: string }> = [];
  for (const posting of unique.values()) {
    const known = deps.getKnownVacancy?.(source.id + ':' + posting.id);
    const knownDescription =
      known?.fullDescription ||
      (known?.description && known.description !== known.title ? known.description : '');
    if (posting.shell) {
      if (known && knownDescription) {
        records.set(posting.id, {
          externalId: posting.id,
          title: known.title || posting.title,
          company: known.company || source.name,
          location: known.location || posting.location,
          remote: known.isRemote ?? false,
          description: knownDescription,
          url: known.url || posting.url,
          datePosted: known.publishedAt,
        });
      } else {
        listingPartial = true;
      }
      continue;
    }
    if (known && knownDescription) {
      records.set(posting.id, {
        externalId: posting.id,
        title: known.title || posting.title,
        company: known.company || source.name,
        location: known.location || posting.location,
        remote: known.isRemote ?? false,
        description: knownDescription,
        url: known.url || posting.url,
        datePosted: known.publishedAt,
      });
    } else {
      unknown.push(posting);
    }
  }

  for (let index = unknown.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    [unknown[index], unknown[swap]] = [unknown[swap]!, unknown[index]!];
  }
  const maxNewDetails = 150;
  const selected = unknown.slice(0, maxNewDetails);
  if (selected.length < unknown.length) listingPartial = true;

  let detailFailed = false;
  let cursor = 0;
  const detailWorker = async () => {
    while (cursor < selected.length) {
      const index = cursor++;
      const posting = selected[index]!;
      const url = new URL(
        'https://api.digitalrecruiters.com/public/v1/careers-site/job-ads/' + encodeURIComponent(posting.id),
      );
      url.searchParams.set('domainName', board);
      url.searchParams.set('locale', locale);
      url.searchParams.set('withJsonld', '1');
      let detail: Record<string, unknown> = {};
      try {
        const result = await fetchDigitalRecruitersJson({ url: url.toString() }, deps);
        detail = objectRecord(objectRecord(result.payload).data ?? result.payload);
      } catch {
        detailFailed = true;
      }
      const additional = objectRecord(detail.additional_info ?? detail.additionalInfo);
      const description = [
        gupyText(detail.description),
        gupyText(detail.profile),
        gupyText(additional.text),
      ].filter(Boolean).join('\n\n');
      if (!description) detailFailed = true;
      const address = objectRecord(detail.address);
      const addressLocation = [
        gupyText(address.city),
        gupyText(address.state),
        gupyText(address.country),
      ].filter(Boolean).join(', ');
      const jsonld = objectRecord(detail.jsonld ?? detail.jsonLd);
      records.set(posting.id, {
        externalId: posting.id,
        title: gupyText(detail.title) || posting.title,
        company: gupyText(detail.brand_name ?? detail.brandName) || source.name,
        location: addressLocation || posting.location,
        remote: false,
        description: description || posting.title,
        url: posting.url,
        datePosted: gupyText(jsonld.datePosted),
      });
    }
  };
  await Promise.all(Array.from({ length: Math.min(2, selected.length) }, () => detailWorker()));

  const vacancies = normalizeJsonSource(source.id, [...records.values()], {
    observedAt,
    sourceName: source.name,
    sourceUrl: siteUrl,
  });
  return listingPartial || detailFailed ? { vacancies, partial: true } : vacancies;
}

function hiringThingListingComplete(html: string, linkIds: ReadonlySet<string>): boolean {
  const empty = /data-testid=["']careers-no-open-positions["'][^>]*>\s*No open positions at this time/i.test(html);
  if (empty) return linkIds.size === 0;
  const component = /<[^>]*data-react-class=["']HiringThing\.Components\.JobFiltersContainer["'][^>]*>/i.exec(html)?.[0];
  const propsRaw = component ? /data-react-props=["']([^"']*)["']/i.exec(component)?.[1] : undefined;
  if (!propsRaw) return false;
  let props: Record<string, unknown>;
  try {
    props = objectRecord(JSON.parse(decodeZohoHtml(propsRaw)));
  } catch {
    return false;
  }
  if (
    props.showAll !== true ||
    !Array.isArray(props.titles) ||
    !Array.isArray(props.remotePositions) ||
    !Array.isArray(props.nonRemotePositions)
  ) return false;
  const ids = props.titles.map((value) => gupyText(objectRecord(value).id));
  const expected = new Set(ids);
  if (!ids.length || expected.size !== ids.length || expected.size !== linkIds.size) return false;
  if (ids.some((id) => !linkIds.has(id))) return false;
  const remote = new Set(props.remotePositions.map((value) => gupyText(value)));
  const nonRemote = new Set(props.nonRemotePositions.map((value) => gupyText(value)));
  if (remote.size + nonRemote.size !== ids.length) return false;
  return [...remote, ...nonRemote].every((id) => expected.has(id));
}

function odooItempropValue(html: string, property: string): string {
  const openingPattern = new RegExp(
    '<([a-z][a-z0-9]*)\\b(?=[^>]*\\bitemprop=["\\\']' + property + '["\\\'])[^>]*>',
    'i',
  );
  const opening = openingPattern.exec(html);
  if (!opening) return '';
  const attribute = /\b(?:content|datetime)=["']([^"']*)["']/i.exec(opening[0])?.[1];
  if (attribute) return gustoHtmlText(attribute);
  const content = elementInnerHtml(html, opening[1]!, opening)?.content ?? '';
  return gustoHtmlText(content);
}

function readOdooMicrodata(html: string) {
  if (!/itemtype=["']https?:\/\/schema\.org\/JobPosting/i.test(html)) return undefined;
  const title = odooItempropValue(html, 'title') ||
    gustoHtmlText(/<h1\b[^>]*>([\s\S]*?)<\/h1\s*>/i.exec(html)?.[1] ?? '');
  const description = odooItempropValue(html, 'description');
  if (!title) return undefined;
  const locality = odooItempropValue(html, 'addressLocality');
  const region = odooItempropValue(html, 'addressRegion');
  const country = odooItempropValue(html, 'addressCountry');
  const location = [locality, region, country].filter(Boolean).join(', ');
  return {
    title,
    company: '',
    description: description || title,
    location,
    remote: /remote/i.test(location) || /remote/i.test(title),
    datePosted: odooItempropValue(html, 'datePosted'),
  };
}

function readCatsoneDetail(html: string) {
  const title = gustoHtmlText(/<h1\b[^>]*>([\s\S]*?)<\/h1\s*>/i.exec(html)?.[1] ?? '');
  const opening = /<([a-z][a-z0-9]*)\b(?=[^>]*\bclass=["'][^"']*\bjob-description\b[^"']*["'])[^>]*>/i.exec(html);
  const descriptionHtml = opening
    ? elementInnerHtml(html, opening[1]!, opening)?.content ?? ''
    : '';
  const description = gustoHtmlText(descriptionHtml);
  const location = gustoHtmlText(
    /<[^>]*data-label=["']Location["'][^>]*>([\s\S]*?)<\/[^>]+>/i.exec(html)?.[1] ?? '',
  );
  if (!title && !description) return undefined;
  return {
    title,
    company: '',
    description: description || title,
    location,
    remote: /remote/i.test(location),
    datePosted: '',
  };
}

function eployFallbackPosting(html: string) {
  const titleHtml = /<h1\b(?=[^>]*\bid=["'][^"']*h1JobTitle[^"']*["'])[^>]*>([\s\S]*?)<\/h1\s*>/i.exec(html)?.[1] ?? '';
  const opening = /<([a-z][a-z0-9]*)\b(?=[^>]*\bclass=["'][^"']*\bvac-details__description\b[^"']*["'])[^>]*>/i.exec(html);
  const descriptionHtml = opening
    ? elementInnerHtml(html, opening[1]!, opening)?.content ?? ''
    : '';
  const title = gustoHtmlText(titleHtml);
  const description = gustoHtmlText(descriptionHtml);
  if (!title || !description) return undefined;
  return { title, company: '', description, location: '', remote: false, employmentType: '', datePosted: '' };
}

const ASHBY_GRAPHQL_LIST_QUERY =
  'query ApiJobBoardWithTeams($organizationHostedJobsPageName: String!) { jobBoard: jobBoardWithTeams(organizationHostedJobsPageName: $organizationHostedJobsPageName) { jobPostings { id title locationName employmentType } } }';
import { readJobPostingMicrodata } from './freehire/jsonLdPosting';
const ASHBY_GRAPHQL_DETAIL_QUERY =
  'query ApiJobPosting($organizationHostedJobsPageName: String!, $jobPostingId: String!) { jobPosting(organizationHostedJobsPageName: $organizationHostedJobsPageName, jobPostingId: $jobPostingId) { id title descriptionHtml locationName } }';

const GR8PEOPLE_SEARCH_QUERY = [
  'query searchJobs($query: String, $start: Int, $first: Int, $after: String, $filters: JobPostingSearchFiltersInput) {',
  '  searchJobs: searchJobPostings(query: $query, start: $start, first: $first, after: $after, filters: $filters) {',
  '    results { nodes { key title descriptionHTML workplaceType postedOn positionType { name } primaryPlace { name } places { nodes { name } } } pageInfo { hasNextPage endCursor } totalCount }',
  '  }',
  '}',
].join('\n');

async function fetchCleverstaffBoard(
  source: VacancySourceConfig,
  board: string,
): Promise<UnifiedVacancy[]> {
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(board)) throw new Error('cleverstaff: invalid tenant alias');
  const target = new URL(source.targetUrl);
  const expectedPath = '/hr/public/getAllOpenVacancy';
  if (
    target.protocol !== 'https:' ||
    target.hostname.toLowerCase() !== 'cleverstaff.net' ||
    target.pathname !== expectedPath ||
    target.searchParams.get('alias') !== board
  ) throw new Error('cleverstaff: unexpected listing endpoint');

  const response = await withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) => {
    const res = await fetch(target.toString(), {
      headers: { ...FETCH_HEADERS, Accept: 'application/json' },
      signal,
    });
    if (!res.ok) throw unreachableError(res);
    return objectRecord(JSON.parse(await readAtsBody(res)) as unknown);
  });
  if (response.status !== 'ok' || !Array.isArray(response.objects)) {
    throw new Error('cleverstaff: open vacancy list missing');
  }
  const closed = new Set(['closed', 'canceled', 'cancelled']);
  const records = response.objects.map(objectRecord)
    .filter((job) => !closed.has(gemText(job.status).toLowerCase()))
    .flatMap((job) => {
      const id = gemText(job.vacancyId);
      const localId = gemText(job.localId);
      const title = gemText(job.position);
      if (!id || !localId || !title) return [];
      const rawType = gemText(job.employmentType);
      const employmentType =
        rawType === 'fullEmployment' ? 'full_time'
          : rawType === 'underemployment' ? 'part_time'
            : rawType === 'projectWork' ? 'contract'
              : undefined;
      const workplace = gemText(job.workCondition);
      const dc = Number(job.dc);
      const datePosted = Number.isFinite(dc) && dc > 0 ? new Date(dc).toISOString() : undefined;
      return [{
        externalId: id,
        title,
        company: source.name,
        location: undefined,
        remote: /remote/i.test(workplace),
        description: gustoHtmlText(gemText(job.descr)) || title,
        employmentType,
        url: 'https://cleverstaff.net/i/vacancy-' + encodeURIComponent(localId),
        datePosted,
      }];
    });
  return normalizeJsonSource(source.id, records, {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
}

async function fetchGr8PeopleBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  const host = board.toLowerCase();
  if (!/^(?:[a-z0-9-]+\.)?(?:gr8people\.com|workgr8\.com)$/.test(host)) {
    throw new Error('gr8people: board must be a hosted careers site');
  }
  const target = new URL(source.targetUrl);
  if (target.protocol !== 'https:' || target.hostname.toLowerCase() !== host || target.pathname.replace(/\/+$/, '') !== '/jobs') {
    throw new Error('gr8people: unexpected /jobs endpoint');
  }
  const html = await fetchAtsHtmlPage(target.toString(), deps);
  const token = /"token"\s*:\s*"(eyJ[^"]+)"/i.exec(html)?.[1];
  if (!token) throw new Error('gr8people: public session token missing from /jobs');

  const items = new Map<string, Record<string, unknown>>();
  let cursorToken = '';
  let complete = false;
  let partial = false;
  const maxPages = 1_000;
  for (let page = 0; page < maxPages; page += 1) {
    const variables: Record<string, unknown> = {
      query: '',
      start: 0,
      first: 50,
      filters: {},
    };
    if (cursorToken) variables.after = cursorToken;
    const response = await withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) => {
      const res = await fetch('https://' + host + '/graphql', {
        method: 'POST',
        headers: {
          ...FETCH_HEADERS,
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + token,
        },
        body: JSON.stringify({ operationName: 'searchJobs', query: GR8PEOPLE_SEARCH_QUERY, variables }),
        signal,
      });
      if (!res.ok) throw unreachableError(res);
      return objectRecord(JSON.parse(await readAtsBody(res)) as unknown);
    });
    if (Array.isArray(response.errors) && response.errors.length > 0) {
      if (page === 0) throw new Error('gr8people: GraphQL search failed');
      partial = true;
      break;
    }
    const data = objectRecord(response.data);
    const search = objectRecord(data.searchJobs);
    const results = objectRecord(search.results);
    if (!Array.isArray(results.nodes)) {
      if (page === 0) throw new Error('gr8people: search results missing');
      partial = true;
      break;
    }
    const pageInfo = objectRecord(results.pageInfo);
    let added = 0;
    for (const raw of results.nodes) {
      const posting = objectRecord(raw);
      const id = gemText(posting.key);
      if (!id || items.has(id)) {
        partial = true;
        continue;
      }
      items.set(id, posting);
      added += 1;
    }
    const hasNext = pageInfo.hasNextPage === true;
    const next = gemText(pageInfo.endCursor);
    if (!hasNext) {
      complete = true;
      break;
    }
    if (!next || added === 0) {
      partial = true;
      break;
    }
    cursorToken = next;
    if (page === maxPages - 1) partial = true;
  }
  if (!complete) partial = true;

  const records = [...items.entries()].map(([id, posting]) => {
    const locationNames: string[] = [];
    const places = objectRecord(posting.places);
    if (Array.isArray(places.nodes)) {
      for (const place of places.nodes) {
        const name = gemText(objectRecord(place).name);
        if (name && !locationNames.includes(name)) locationNames.push(name);
      }
    }
    const primary = gemText(objectRecord(posting.primaryPlace).name);
    if (!locationNames.length && primary) locationNames.push(primary);
    const location = locationNames.join('; ');
    const workplace = gemText(posting.workplaceType).toLowerCase();
    const positionType = gemText(objectRecord(posting.positionType).name).toLowerCase();
    const employmentType =
      /full[ -]?time/.test(positionType) ? 'full_time'
        : /part[ -]?time/.test(positionType) ? 'part_time'
          : undefined;
    const title = gemText(posting.title);
    return {
      externalId: id,
      title,
      company: source.name,
      location: location || undefined,
      remote: /remote/.test(workplace) || /remote/i.test(location),
      description: gustoHtmlText(gemText(posting.descriptionHTML)) || title,
      employmentType,
      url: 'https://' + host + '/jobs/' + encodeURIComponent(id),
      datePosted: gemText(posting.postedOn) || undefined,
    };
  }).filter((posting) => posting.title);
  const vacancies = normalizeJsonSource(source.id, records, {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
  return partial ? { vacancies, partial: true } : vacancies;
}

async function fetchDarwinboxBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9][a-z0-9-]*\.darwinbox\.(?:in|com)$/i.test(board)) throw new Error('darwinbox: invalid tenant host');
  const target = new URL(source.targetUrl);
  const endpoint = '/ms/candidateapi/job/alljobs';
  if (target.protocol !== 'https:' || target.hostname.toLowerCase() !== board.toLowerCase() || target.pathname !== endpoint) {
    throw new Error('darwinbox: unexpected public listing endpoint');
  }
  const headers = { ...FETCH_HEADERS, Accept: 'application/json', 'Content-Type': 'application/json' };
  const request = async (page: number): Promise<Record<string, unknown>> => {
    const body = JSON.stringify({ page, limit: 100 });
    const direct = await withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) => {
      return fetch(target.toString(), { method: 'POST', headers, body, signal });
    });
    let textBody = '';
    if (direct.status === 200) textBody = await readAtsBody(direct);
    else if (direct.status === 403) {
      const fallback = await (deps.fetchWithStealth ?? fetchWithStealthFallback)(target.toString(), {
        method: 'POST',
        headers,
        body,
      });
      if (fallback.status < 200 || fallback.status >= 300) throw unreachableError(direct);
      textBody = fallback.body;
    } else {
      throw unreachableError(direct);
    }
    return objectRecord(JSON.parse(textBody) as unknown);
  };

  const records: unknown[] = [];
  const seen = new Set<string>();
  let total: number | undefined;
  let partial = false;
  let complete = false;
  const maxPages = 500;
  for (let page = 1; page <= maxPages; page += 1) {
    let response: Record<string, unknown>;
    try {
      response = await request(page);
    } catch (error: unknown) {
      if (page === 1) throw error;
      partial = true;
      break;
    }
    const declared = Number(response.job_counts);
    if (response.status !== 'success' || !Array.isArray(response.data) || !Number.isFinite(declared) || declared < 0) {
      if (page === 1) throw new Error('darwinbox: listing response missing count or data');
      partial = true;
      break;
    }
    if (total === undefined) total = declared;
    else if (total !== declared) {
      partial = true;
      break;
    }
    const rows = response.data.map(objectRecord);
    for (const row of rows) {
      const rawId = row.id;
      const id = typeof rawId === 'number' ? String(rawId) : gemText(rawId);
      const title = gemText(row.title);
      if (!id || !title || seen.has(id)) {
        partial = true;
        continue;
      }
      seen.add(id);
      const rawLocations = Array.isArray(row.officelocations_without_area)
        ? row.officelocations_without_area
        : [];
      const location = [...new Set(rawLocations.map((value) =>
        gemText(value).replace(/\r/g, '').replace(/\s+/g, ' ').trim()
      ).filter(Boolean))].join('; ');
      const rawPosted = Number(row.posted_on);
      const datePosted = Number.isFinite(rawPosted) && rawPosted > 0
        ? new Date(rawPosted * 1000).toISOString()
        : undefined;
      const type = gemText(row.emp_type_name).toLowerCase();
      const employmentType =
        /intern/.test(type) ? 'internship'
          : /part[ -]?time/.test(type) ? 'part_time'
            : /contract|temporary|freelance/.test(type) ? 'contract'
              : /full[ -]?time|permanent/.test(type) ? 'full_time'
                : undefined;
      records.push({
        externalId: id,
        title,
        company: source.name,
        location: location || undefined,
        remote: row.is_remote === 1 || /remote/i.test(location) || /remote/i.test(title),
        description: gustoHtmlText(gemText(row.jd)) || title,
        employmentType,
        url: 'https://' + board.toLowerCase() + '/ms/candidatev2/main/careers/jobDetails/' + encodeURIComponent(id),
        datePosted,
      });
    }
    if (rows.length === 0) {
      complete = seen.size === declared;
      if (!complete) partial = true;
      break;
    }
    if (seen.size >= declared) {
      complete = seen.size === declared;
      if (!complete) partial = true;
      break;
    }
    if (page === maxPages) partial = true;
  }
  if (!complete) partial = true;
  const vacancies = normalizeJsonSource(source.id, records, {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
  return partial ? { vacancies, partial: true } : vacancies;
}

async function fetchGreytHrBoard(
  source: VacancySourceConfig,
  board: string,
): Promise<UnifiedVacancy[]> {
  if (!/^[a-z0-9][a-z0-9-]*\.greythr\.com$/i.test(board)) throw new Error('greythr: invalid tenant host');
  const target = new URL(source.targetUrl);
  const base = 'https://' + board.toLowerCase() + '/hire';
  if (
    target.protocol !== 'https:' ||
    target.hostname.toLowerCase() !== board.toLowerCase() ||
    target.pathname !== '/hire/api/career/published_jobs/'
  ) throw new Error('greythr: unexpected published jobs endpoint');

  const listing = await withRequestTimeout(JSON_SOURCE_TIMEOUT_MS, async (signal) => {
    const response = await fetch(target.toString(), {
      method: 'POST',
      headers: { ...FETCH_HEADERS, Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
      signal,
    });
    if (!response.ok) throw unreachableError(response);
    return objectRecord(JSON.parse(await readAtsBody(response)) as unknown);
  });
  if (!Array.isArray(listing.data)) throw new Error('greythr: public jobs data missing');

  let categories: Record<string, unknown> = {};
  try {
    const response = await withRequestTimeout(JSON_SOURCE_TIMEOUT_MS, async (signal) => {
      const res = await fetch(base + '/api/greythr/emp-category/', {
        headers: { ...FETCH_HEADERS, Accept: 'application/json' },
        signal,
      });
      if (!res.ok) throw unreachableError(res);
      return objectRecord(JSON.parse(await readAtsBody(res)) as unknown);
    });
    categories = objectRecord(response.value);
  } catch {
    // Open jobs are still usable without tenant location names.
  }

  const records = listing.data.map(objectRecord).flatMap((job) => {
    const id = gemText(job.id);
    const title = gemText(job.title);
    if (!id || !title) return [];
    const locationIds = Array.isArray(job.locations) ? job.locations.map(gemText) : [];
    const location = [...new Set(locationIds.map((value) =>
      gemText(objectRecord(categories[value]).name) || value
    ).filter(Boolean))].join('; ');
    const rawUrl = gemText(job.apply_url);
    let url = base + '/jobs/' + encodeURIComponent(gemText(job.slug));
    try {
      const candidate = new URL(rawUrl);
      if (candidate.protocol === 'https:' && candidate.hostname.toLowerCase() === board.toLowerCase()) {
        url = candidate.toString();
      }
    } catch {
      // Use the canonical tenant vacancy URL.
    }
    const jobType = gemText(job.job_type).toLowerCase();
    const employmentType =
      jobType === 'full-time' ? 'full_time'
        : jobType === 'part-time' ? 'part_time'
          : jobType === 'internship' ? 'internship'
            : /contract/.test(jobType) ? 'contract'
              : undefined;
    const posted = gemText(job.published_on) || gemText(job.created_at);
    return [{
      externalId: id,
      title,
      company: source.name,
      location: location || undefined,
      remote: job.is_remote === true || /remote/i.test(location),
      description: gustoHtmlText(gemText(job.description)) || title,
      employmentType,
      url,
      datePosted: posted || undefined,
    }];
  });
  return normalizeJsonSource(source.id, records, {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
}

async function fetchAshbyGraphqlBoard(
  source: VacancySourceConfig,
  board: string,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9][a-z0-9._-]*$/i.test(board)) throw new Error('ashbygraphql: invalid board slug');
  const target = new URL(source.targetUrl);
  if (target.protocol !== 'https:' || target.hostname.toLowerCase() !== 'jobs.ashbyhq.com' ||
      target.pathname !== '/api/non-user-graphql') {
    throw new Error('ashbygraphql: unexpected GraphQL endpoint');
  }

  const request = async (
    operationName: string,
    query: string,
    variables: Record<string, string>,
  ): Promise<Record<string, unknown>> => {
    return withRequestTimeout(JSON_SOURCE_TIMEOUT_MS, async (signal) => {
      const url = new URL(target);
      url.searchParams.set('op', operationName);
      const response = await fetch(url.toString(), {
        method: 'POST',
        headers: { ...FETCH_HEADERS, Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ operationName, variables, query }),
        signal,
      });
      if (!response.ok) throw unreachableError(response);
      const payload = objectRecord(JSON.parse(await readAtsBody(response)) as unknown);
      if (Array.isArray(payload.errors) && payload.errors.length > 0) throw new Error('ashbygraphql: GraphQL returned errors');
      return objectRecord(payload.data);
    });
  };

  const listing = await request('ApiJobBoardWithTeams', ASHBY_GRAPHQL_LIST_QUERY, {
    organizationHostedJobsPageName: board,
  });
  const boardData = objectRecord(listing.jobBoard);
  if (!Array.isArray(boardData.jobPostings)) throw new Error('ashbygraphql: jobPostings list missing');
  const items = boardData.jobPostings.map(objectRecord);
  const records: unknown[] = new Array(items.length);
  let detailFailed = false;
  let cursor = 0;
  const detailWorker = async () => {
    while (cursor < items.length) {
      const index = cursor++;
      const item = items[index]!;
      const id = gemText(item.id);
      const title = gemText(item.title);
      if (!id || !title) {
        detailFailed = true;
        continue;
      }
      let description = '';
      let detailTitle = '';
      let location = gemText(item.locationName);
      try {
        const detail = await request('ApiJobPosting', ASHBY_GRAPHQL_DETAIL_QUERY, {
          organizationHostedJobsPageName: board,
          jobPostingId: id,
        });
        const posting = objectRecord(detail.jobPosting);
        description = gustoHtmlText(gemText(posting.descriptionHtml));
        detailTitle = gemText(posting.title);
        location = gemText(posting.locationName) || location;
        if (!description) detailFailed = true;
      } catch {
        detailFailed = true;
      }
      const employment = gemText(item.employmentType).toLowerCase();
      const employmentType =
        /full/.test(employment) ? 'full_time'
          : /part/.test(employment) ? 'part_time'
            : /intern/.test(employment) ? 'internship'
              : /contract|temporary/.test(employment) ? 'contract'
                : undefined;
      records[index] = {
        externalId: id,
        title: detailTitle || title,
        company: source.name,
        location: location || undefined,
        remote: /remote/i.test(location),
        description: description || title,
        employmentType,
        url: 'https://jobs.ashbyhq.com/' + encodeURIComponent(board) + '/' + encodeURIComponent(id),
      };
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, items.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, records.filter(Boolean), {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
  return detailFailed ? { vacancies, partial: true } : vacancies;
}

async function fetchBullhornBoard(
  source: VacancySourceConfig,
  board: string,
): Promise<UnifiedVacancy[] | SourceReading> {
  const match = /^([0-9]+):([a-z0-9]+)$/i.exec(board);
  if (!match?.[1] || !match?.[2]) throw new Error('bullhorn: board must be <cluster>:<corpToken>');
  const cluster = match[1];
  const corpToken = match[2];
  const host = 'public-rest' + cluster + '.bullhornstaffing.com';
  const base = new URL('https://' + host + '/rest-services/' + encodeURIComponent(corpToken) + '/search/JobOrder');
  const target = new URL(source.targetUrl);
  if (target.protocol !== 'https:' || target.hostname.toLowerCase() !== host || target.pathname !== base.pathname) {
    throw new Error('bullhorn: unexpected public REST endpoint');
  }

  const pageSize = 500;
  const maxPages = 40;
  const seen = new Set<string>();
  const records: unknown[] = [];
  let total: number | undefined;
  let partial = false;
  let complete = false;
  for (let page = 0; page < maxPages; page += 1) {
    const url = new URL(base);
    const query = new URLSearchParams({
      query: '(isOpen:1)',
      fields: 'id,title,publicDescription,address(city,state,countryName),dateAdded,employmentType',
      sort: '-dateAdded',
      count: String(pageSize),
      start: String(page * pageSize),
    });
    url.search = query.toString();
    let response: Record<string, unknown>;
    try {
      response = await withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) => {
        const res = await fetch(url.toString(), {
          headers: { ...FETCH_HEADERS, Accept: 'application/json' },
          signal,
        });
        if (!res.ok) throw unreachableError(res);
        return objectRecord(JSON.parse(await readAtsBody(res)) as unknown);
      });
    } catch (error: unknown) {
      if (page === 0) throw error;
      partial = true;
      break;
    }
    const declared = Number(response.total);
    if (!Array.isArray(response.data) || !Number.isFinite(declared) || declared < 0) {
      if (page === 0) throw new Error('bullhorn: search response missing data or total');
      partial = true;
      break;
    }
    if (total === undefined) total = declared;
    else if (total !== declared) {
      partial = true;
      break;
    }
    const items = response.data.map(objectRecord);
    let added = 0;
    for (const item of items) {
      const rawId = item.id;
      const id = typeof rawId === 'number' ? String(rawId) : gemText(rawId);
      const title = gemText(item.title);
      if (!id || !title || seen.has(id)) {
        partial = true;
        continue;
      }
      seen.add(id);
      added += 1;
      const address = objectRecord(item.address);
      const location = [gemText(address.city), gemText(address.state)].filter(Boolean).join(', ') ||
        gemText(address.countryName);
      const dateAdded = Number(item.dateAdded);
      const datePosted = Number.isFinite(dateAdded) && dateAdded > 0
        ? new Date(dateAdded).toISOString()
        : undefined;
      const type = gemText(item.employmentType).toLowerCase();
      const employmentType =
        /intern/.test(type) ? 'internship'
          : /part[ -]?time/.test(type) ? 'part_time'
            : /contract|temp|seasonal/.test(type) ? 'contract'
              : /full[ -]?time|permanent|direct hire/.test(type) ? 'full_time'
                : undefined;
      records.push({
        externalId: id,
        title,
        company: source.name,
        location: location || undefined,
        remote: /remote/i.test(location),
        description: gemText(item.publicDescription) || title,
        employmentType,
        url: 'https://' + host + '/rest-services/' + encodeURIComponent(corpToken) + '/entity/JobOrder/' + encodeURIComponent(id),
        datePosted,
      });
    }
    if (items.length === 0 || seen.size >= declared) {
      complete = seen.size === declared;
      if (!complete) partial = true;
      break;
    }
    if (added === 0) {
      partial = true;
      break;
    }
    if (page === maxPages - 1) partial = true;
  }
  if (!complete) partial = true;
  const vacancies = normalizeJsonSource(source.id, records, {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
  return partial ? { vacancies, partial: true } : vacancies;
}

async function fetchDoverBoard(
  source: VacancySourceConfig,
  board: string,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(board)) throw new Error('dover: invalid board slug');
  const target = new URL(source.targetUrl);
  const expectedPath = '/api/v1/careers-page-slug/' + encodeURIComponent(board);
  if (target.protocol !== 'https:' || target.hostname.toLowerCase() !== 'app.dover.com' || target.pathname !== expectedPath) {
    throw new Error('dover: unexpected slug resolution URL');
  }
  const getJson = async (url: string): Promise<Record<string, unknown>> => {
    return withRequestTimeout(JSON_SOURCE_TIMEOUT_MS, async (signal) => {
      const response = await fetch(url, {
        headers: { ...FETCH_HEADERS, Accept: 'application/json' },
        signal,
      });
      if (!response.ok) throw unreachableError(response);
      return objectRecord(JSON.parse(await readAtsBody(response)) as unknown);
    });
  };

  const resolved = await getJson(target.toString());
  const clientId = gemText(resolved.id);
  if (!clientId) throw new Error('dover: board slug has no client id');
  let next = 'https://app.dover.com/api/v1/careers-page/' + encodeURIComponent(clientId) + '/jobs?limit=300&offset=0';
  const postings = new Map<string, Record<string, unknown>>();
  let partial = false;
  let complete = false;
  const maxPages = 200;
  for (let page = 0; page < maxPages && next; page += 1) {
    const current = new URL(next);
    if (current.protocol !== 'https:' || current.hostname.toLowerCase() !== 'app.dover.com' ||
        !current.pathname.startsWith('/api/v1/careers-page/')) {
      partial = true;
      break;
    }
    let response: Record<string, unknown>;
    try {
      response = await getJson(current.toString());
    } catch (error: unknown) {
      if (page === 0) throw error;
      partial = true;
      break;
    }
    if (!Array.isArray(response.results)) {
      if (page === 0) throw new Error('dover: listing results missing');
      partial = true;
      break;
    }
    for (const raw of response.results) {
      const posting = objectRecord(raw);
      const id = gemText(posting.id);
      if (!id || postings.has(id)) {
        partial = true;
        continue;
      }
      if (posting.is_published === true && posting.is_sample !== true) postings.set(id, posting);
    }
    const rawNext = gemText(response.next);
    if (!rawNext) {
      complete = true;
      break;
    }
    next = new URL(rawNext, current).toString();
    if (page === maxPages - 1) partial = true;
  }
  if (!complete) partial = true;

  const items = [...postings.values()];
  const records: unknown[] = new Array(items.length);
  let detailFailed = false;
  let cursor = 0;
  const detailWorker = async () => {
    while (cursor < items.length) {
      const index = cursor++;
      const listing = items[index]!;
      const id = gemText(listing.id);
      const title = gemText(listing.title);
      const listedLocations = Array.isArray(listing.locations) ? listing.locations.map(objectRecord) : [];
      let details: Record<string, unknown> = {};
      try {
        details = await getJson('https://app.dover.com/api/v1/inbound/application-portal-job/' + encodeURIComponent(id));
        if (details.active === false || details.is_private === true) continue;
      } catch {
        detailFailed = true;
      }
      const detailLocations = Array.isArray(details.locations) ? details.locations.map(objectRecord) : [];
      const locations = detailLocations.length > 0 ? detailLocations : listedLocations;
      const location = [...new Set(locations.map((item) => {
        const option = objectRecord(item.location_option);
        return gemText(option.display_name) ||
          [gemText(option.city), gemText(option.state), gemText(option.country)].filter(Boolean).join(', ');
      }).filter(Boolean))].join('; ');
      const workplace = (gemText(details.workplace_type) || gemText(listing.workplace_type)).toLowerCase();
      const compensation = objectRecord(details.compensation);
      const employmentRaw = gemText(compensation.employment_type).toLowerCase();
      const employmentType =
        /full/.test(employmentRaw) ? 'full_time'
          : /part/.test(employmentRaw) ? 'part_time'
            : /intern/.test(employmentRaw) ? 'internship'
              : /contract|freelance|temporary/.test(employmentRaw) ? 'contract'
                : undefined;
      const description = gemText(details.user_provided_description);
      records[index] = {
        externalId: id,
        title: gemText(details.title) || title,
        company: source.name,
        location: location || undefined,
        remote: /remote/.test(workplace) || /remote/i.test(location),
        description: gustoHtmlText(description) || title,
        employmentType,
        url: 'https://app.dover.com/apply/' + encodeURIComponent(board) + '/' + encodeURIComponent(id),
      };
      if (!description) detailFailed = true;
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, items.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, records.filter(Boolean), {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
  return partial || detailFailed ? { vacancies, partial: true } : vacancies;
}

function easycruitDepartments(xml: string): Array<{ id: string; url: string }> {
  return [...xml.matchAll(/<Department\b([^>]*)>([\s\S]*?)<\/Department>/gi)]
    .map((match) => ({
      id: /\bid=["']([^"']+)["']/i.exec(match[1] ?? '')?.[1] ?? '',
      url: gethiredXmlTag(match[2] ?? '', 'VacancyURL'),
    }))
    .filter((department) => department.url)
    .sort((a, b) => a.id.length - b.id.length || a.id.localeCompare(b.id));
}

function easycruitVersion(xml: string): string {
  return /<Version\b[^>]*>([\s\S]*?)<\/Version>/i.exec(xml)?.[1] ?? '';
}

function easycruitEmploymentType(xml: string): string | undefined {
  const values = [...xml.matchAll(/<Item\b([^>]*)\/?>/gi)].map((match) => {
    const attrs = match[1] ?? '';
    return {
      type: /\btype=["']([^"']+)["']/i.exec(attrs)?.[1]?.toLowerCase() ?? '',
      id: /\bid=["']([^"']+)["']/i.exec(attrs)?.[1]?.toLowerCase() ?? '',
    };
  });
  const duration = values.filter((value) => value.type === 'duration').map((value) => value.id);
  const extent = values.filter((value) => value.type === 'extent').map((value) => value.id);
  if (duration.some((value) => /intern|trainee/.test(value))) return 'internship';
  if (duration.some((value) => /contract|temporary|fixed-term|seasonal|extra-help/.test(value))) return 'contract';
  if (extent.length === 1 && /fulltime/.test(extent[0]!)) return 'full_time';
  if (extent.length === 1 && /parttime/.test(extent[0]!)) return 'part_time';
  return undefined;
}

let harriRequestQueue: Promise<void> = Promise.resolve();
let harriNextRequestAt = 0;

async function paceHarriRequest(deps: MultiSourceFetcherDeps): Promise<void> {
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? defaultSleep;
  const queued = harriRequestQueue.then(async () => {
    const delay = Math.max(0, harriNextRequestAt - now());
    if (delay > 0) await sleep(delay);
    harriNextRequestAt = now() + 200;
  });
  harriRequestQueue = queued.then(() => undefined, () => undefined);
  await queued;
}

async function fetchHrmanagerBoard(
  source: VacancySourceConfig,
  board: string,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[A-Za-z0-9_-]+$/.test(board)) throw new Error('hrmanager: invalid customer alias');
  const target = new URL(source.targetUrl);
  const expectedPath = '/jobportal.svc/' + encodeURIComponent(board) + '/positionlist/json/';
  if (target.protocol !== 'https:' || target.hostname.toLowerCase() !== 'api.hr-manager.net' || target.pathname !== expectedPath) {
    throw new Error('hrmanager: unexpected positionlist endpoint');
  }
  const response = await withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) => {
    const res = await fetch(target.toString(), {
      headers: { ...FETCH_HEADERS, Accept: 'application/json' },
      signal,
    });
    if (!res.ok) throw unreachableError(res);
    return objectRecord(JSON.parse(await readAtsBody(res)) as unknown);
  });
  const transaction = objectRecord(response.TransactionStatus);
  const countSearch = Number(response.PositionCountSearch);
  const countList = Number(response.PositionCountList);
  if (
    transaction.StatusCode !== 0 ||
    !Array.isArray(response.Items) ||
    !Number.isFinite(countSearch) ||
    !Number.isFinite(countList) ||
    String(response.CustomerAlias).toLowerCase() !== board.toLowerCase()
  ) throw new Error('hrmanager: listing envelope failed validation');

  const items = response.Items.map(objectRecord);
  const seen = new Set<string>();
  let partial = items.length !== countList || countSearch > 2_000 || countSearch - items.length > 2;
  const records = items.flatMap((item) => {
    const id = typeof item.Id === 'number' ? String(item.Id) : gemText(item.Id);
    const title = gemText(item.Name);
    const projectType = gemText(item.ProjectType);
    if (!id || !title || seen.has(id)) {
      partial = true;
      return [];
    }
    seen.add(id);
    if (projectType === 'OpenApplication') return [];
    const rawUrl = gemText(item.AdvertisementURL);
    let url = '';
    try {
      const candidate = new URL(rawUrl);
      if (candidate.protocol === 'https:') url = candidate.toString();
    } catch {
      url = '';
    }
    if (!url) {
      partial = true;
      return [];
    }
    const workplace = gemText(item.WorkPlace);
    const locationNames = Array.isArray(item.PositionLocationMultiSelection)
      ? item.PositionLocationMultiSelection.map((entry) => gemText(objectRecord(entry).Name)).filter(Boolean)
      : [];
    const department = objectRecord(item.Department);
    const location = workplace || locationNames.join('; ') ||
      [gemText(department.City), gemText(department.Country)].filter(Boolean).join(', ');
    const advertisements = Array.isArray(item.Advertisements)
      ? item.Advertisements.map(objectRecord)
      : [];
    const ad = advertisements.find((entry) => gemText(entry.Content));
    const description = ad
      ? [gemText(ad.Introduction), gemText(ad.Content)].filter(Boolean).join('\n')
      : '';
    const rawDate = gemText(item.Published) || gemText(item.Created);
    const millis = /^\/Date\((-?\d+)(?:[+-]\d{4})?\)\/$/.exec(rawDate)?.[1];
    const datePosted = millis && Number(millis) > 0 ? new Date(Number(millis)).toISOString() : undefined;
    return [{
      externalId: id,
      title,
      company: source.name,
      location: location || undefined,
      remote: /remote/i.test(location),
      description: gustoHtmlText(description) || title,
      url,
      datePosted,
    }];
  });
  if (seen.size !== countList || countSearch > 2_000) partial = true;
  const vacancies = normalizeJsonSource(source.id, records, {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
  return partial ? { vacancies, partial: true } : vacancies;
}

interface HiringRoomCard {
  readonly id: string;
  readonly title: string;
  readonly location: string;
  readonly schedule: string;
  readonly modality: string;
}

function hiringRoomCards(fragment: string): HiringRoomCard[] {
  const cards = new Map<string, HiringRoomCard>();
  for (const match of fragment.matchAll(/<a\b[^>]*>/gi)) {
    const opening = match[0];
    const href = /\bhref\s*=\s*["']([^"']+)["']/i.exec(opening)?.[1] ?? '';
    const id = /\/jobs\/get_vacancy\/([0-9a-f]{24})(?:[/?#]|$)/i.exec(href)?.[1] ?? '';
    if (!id || cards.has(id)) continue;
    const start = (match.index ?? 0) + opening.length;
    const end = fragment.indexOf('</a', start);
    const card = end >= start ? fragment.slice(start, end) : '';
    const title = gustoHtmlText(/<h4\b[^>]*class=["'][^"']*\bname__vacancy\b[^"']*["'][^>]*>([\s\S]*?)<\/h4\s*>/i.exec(card)?.[1] ?? '') ||
      gustoHtmlText(card);
    if (!title) continue;
    const iconValue = (icon: string) => {
      const match = new RegExp(
        '<i\\b(?=[^>]*\\bclass=["\\\'][^"\\\']*\\b' + icon + '\\b[^"\\\']*["\\\'])[^>]*>[\\s\\S]*?<\\/i>((?:(?!<i\\b)[\\s\\S])*)',
        'i',
      ).exec(card);
      return gustoHtmlText(match?.[1] ?? '');
    };
    cards.set(id, {
      id,
      title,
      location: iconValue('hr-Location-pin'),
      schedule: iconValue('hr-Clock'),
      modality: iconValue('hr-Company') || iconValue('hr-Remote'),
    });
  }
  return [...cards.values()];
}

function hiringRoomDescription(html: string): string {
  const sections = [...html.matchAll(/<div\b(?=[^>]*\bclass=["'][^"']*\bjob-description-content\b[^"']*["'])[^>]*>/gi)];
  const bodies: string[] = [];
  for (const opening of sections) {
    const content = elementInnerHtml(html, 'div', opening)?.content ?? '';
    const body = gustoHtmlText(content);
    if (body) bodies.push(body);
  }
  return bodies.join('\n\n');
}

function briefhqJobPostings(html: string): Record<string, unknown>[] {
  const found: Record<string, unknown>[] = [];
  const visit = (value: unknown) => {
    if (Array.isArray(value)) {
      for (const item of value) visit(item);
      return;
    }
    const item = objectRecord(value);
    const type = item['@type'];
    const types = Array.isArray(type) ? type.map(gemText) : [gemText(type)];
    if (types.some((entry) => entry.toLowerCase() === 'jobposting')) {
      found.push(item);
      return;
    }
    for (const key of ['@graph', 'mainEntity', 'itemListElement']) {
      if (item[key]) visit(item[key]);
    }
  };
  for (const match of html.matchAll(/<script\b(?=[^>]*\btype=["']application\/ld\+json["'])[^>]*>([\s\S]*?)<\/script\s*>/gi)) {
    const raw = match[1] ?? '';
    try {
      visit(JSON.parse(raw));
    } catch {
      continue;
    }
  }
  return found;
}

function briefhqLocation(posting: Record<string, unknown>): string {
  const node = posting.jobLocation;
  const locations = Array.isArray(node) ? node : node ? [node] : [];
  return [...new Set(locations.map((value) => {
    const place = objectRecord(value);
    const address = objectRecord(place.address);
    return [
      gemText(address.addressLocality),
      gemText(address.addressRegion),
      gemText(address.addressCountry),
    ].filter(Boolean).join(', ');
  }).filter(Boolean))].join('; ');
}

async function fetchBriefhqBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[]> {
  const normalized = board.replace(/\/+$/, '');
  if (normalized !== 'briefhq.ai/careers') throw new Error('briefhq: unsupported career page path');
  const target = new URL(source.targetUrl);
  if (target.protocol !== 'https:' || target.hostname.toLowerCase() !== 'briefhq.ai' || target.pathname !== '/careers') {
    throw new Error('briefhq: unexpected careers URL');
  }
  const html = await fetchAtsHtmlPage(target.toString(), deps);
  const items = briefhqJobPostings(html);
  const records = items.flatMap((posting) => {
    const identifier = posting.identifier;
    const externalId = typeof identifier === 'string'
      ? identifier
      : gemText(objectRecord(identifier).value) || gemText(posting.url);
    const title = gemText(posting.title);
    const url = gemText(posting.url);
    if (!title || !url) return [];
    const company = gemText(objectRecord(posting.hiringOrganization).name) || source.name;
    return [{
      externalId: externalId || url,
      title,
      company,
      location: briefhqLocation(posting) || undefined,
      remote: /telecommute/i.test(gemText(posting.jobLocationType)),
      description: gustoHtmlText(gemText(posting.description)) || title,
      employmentType: gemText(posting.employmentType) || undefined,
      url,
      datePosted: gemText(posting.datePosted) || undefined,
    }];
  });
  return normalizeJsonSource(source.id, records, {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
}

async function fetchHiringroomBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(board)) throw new Error('hiringroom: invalid tenant slug');
  const host = board.toLowerCase() + '.hiringroom.com';
  const target = new URL(source.targetUrl);
  const expectedPath = '/jobs/getVacanciesForPortal/1';
  if (target.protocol !== 'https:' || target.hostname.toLowerCase() !== host || target.pathname !== expectedPath) {
    throw new Error('hiringroom: unexpected listing endpoint');
  }

  const maxPages = 200;
  const cards = new Map<string, HiringRoomCard>();
  let total: number | undefined;
  let partial = false;
  let complete = false;
  for (let page = 1; page <= maxPages; page += 1) {
    const url = 'https://' + host + '/jobs/getVacanciesForPortal/' + String(page);
    let response: Record<string, unknown>;
    try {
      response = await withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) => {
        const res = await fetch(url, {
          method: 'POST',
          headers: { ...FETCH_HEADERS, Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ selectedPage: String(page), typePortal: 'external' }).toString(),
          signal,
        });
        if (!res.ok) throw unreachableError(res);
        return objectRecord(JSON.parse(await readAtsBody(res)) as unknown);
      });
    } catch (error: unknown) {
      if (page === 1) throw error;
      partial = true;
      break;
    }
    const data = objectRecord(response.data);
    const declared = Number(data.total_vacancies);
    const html = gemText(data.htmlContent);
    if (response.result !== 'success' || !Number.isFinite(declared) || declared < 0 || !html) {
      if (page === 1) throw new Error('hiringroom: invalid listing response');
      partial = true;
      break;
    }
    if (total === undefined) total = declared;
    else if (total !== declared) {
      partial = true;
      break;
    }
    const pageCards = hiringRoomCards(html);
    for (const card of pageCards) {
      if (!cards.has(card.id)) cards.set(card.id, card);
    }
    if (cards.size >= declared) {
      complete = cards.size === declared;
      if (!complete) partial = true;
      break;
    }
    if (pageCards.length === 0) {
      partial = true;
      break;
    }
    if (page === maxPages) partial = true;
  }
  if (!complete) partial = true;

  const items = [...cards.values()];
  const records: unknown[] = new Array(items.length);
  let detailFailed = false;
  let cursor = 0;
  const detailWorker = async () => {
    while (cursor < items.length) {
      const index = cursor++;
      const card = items[index]!;
      const url = 'https://' + host + '/jobs/get_vacancy/' + encodeURIComponent(card.id);
      try {
        const html = await fetchAtsHtmlPage(url, deps);
        const description = hiringRoomDescription(html);
        if (!description) {
          detailFailed = true;
          continue;
        }
        const schedule = card.schedule.toLowerCase();
        const employmentType =
          schedule === 'full-time' ? 'full_time'
            : schedule === 'part time' ? 'part_time'
              : /freelance|eventual/.test(schedule) ? 'contract'
                : /pasant/.test(schedule) ? 'internship'
                  : undefined;
        const modality = card.modality.toLowerCase();
        records[index] = {
          externalId: card.id,
          title: card.title,
          company: source.name,
          location: card.location || undefined,
          remote: /remoto|remote/.test(modality) || /remote/i.test(card.location),
          description,
          employmentType,
          url,
        };
      } catch {
        detailFailed = true;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, items.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, records.filter(Boolean), {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
  return partial || detailFailed ? { vacancies, partial: true } : vacancies;
}

async function fetchHarriBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(board)) throw new Error('harri: invalid brand slug');
  const target = new URL(source.targetUrl);
  const expectedPath = '/core/api/v1/profile/slug/' + encodeURIComponent(board);
  if (target.protocol !== 'https:' || target.hostname.toLowerCase() !== 'gateway.harri.com' || target.pathname !== expectedPath) {
    throw new Error('harri: unexpected brand lookup endpoint');
  }

  const getJson = async (url: string): Promise<Record<string, unknown>> => {
    await paceHarriRequest(deps);
    return withRequestTimeout(JSON_SOURCE_TIMEOUT_MS, async (signal) => {
      const response = await fetch(url, {
        headers: { ...FETCH_HEADERS, Accept: 'application/json' },
        signal,
      });
      if (!response.ok) throw unreachableError(response);
      return objectRecord(JSON.parse(await readAtsBody(response)) as unknown);
    });
  };
  const postJson = async (url: string, body: unknown): Promise<Record<string, unknown>> => {
    await paceHarriRequest(deps);
    return withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) => {
      const response = await fetch(url, {
        method: 'POST',
        headers: { ...FETCH_HEADERS, Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal,
      });
      if (!response.ok) throw unreachableError(response);
      return objectRecord(JSON.parse(await readAtsBody(response)) as unknown);
    });
  };

  const profileEnvelope = await getJson(target.toString());
  const profile = objectRecord(profileEnvelope.data);
  const brandId = Number(profile.id);
  if (!Number.isFinite(brandId) || brandId <= 0 || gemText(profile.type) !== 'brand' || profile.is_archived === true) {
    throw new Error('harri: slug did not resolve to an active brand');
  }

  const pageSize = 100;
  const maxPages = 100;
  const listed = new Map<string, Record<string, unknown>>();
  let total: number | undefined;
  let partial = false;
  let complete = false;
  for (let page = 0; page < maxPages; page += 1) {
    const start = page * pageSize;
    let response: Record<string, unknown>;
    try {
      response = await postJson('https://gateway.harri.com/core/api/v1/harri_search/search_jobs', {
        start,
        size: pageSize,
        source: 'web',
        brand_level_ids: [brandId],
        sort: ['publish_date'],
        sort_type: 'desc',
        flow: 'CAREER_PORTAL',
      });
    } catch (error: unknown) {
      if (page === 0) throw error;
      partial = true;
      break;
    }
    const data = objectRecord(response.data);
    const hits = Number(data.hits);
    if (!Array.isArray(data.results) || !Number.isFinite(hits) || hits < 0) {
      if (page === 0) throw new Error('harri: invalid search response');
      partial = true;
      break;
    }
    if (total === undefined) total = hits;
    else if (total !== hits) {
      partial = true;
      break;
    }
    const rows = data.results.map(objectRecord);
    for (const row of rows) {
      const rawId = row.id;
      const id = typeof rawId === 'number' ? String(rawId) : gemText(rawId);
      if (!id || listed.has(id)) {
        partial = true;
        continue;
      }
      listed.set(id, row);
    }
    if (rows.length === 0 || listed.size >= hits) {
      complete = listed.size === hits;
      if (!complete) partial = true;
      break;
    }
    if (page === maxPages - 1) partial = true;
  }
  if (!complete) partial = true;

  const items = [...listed.values()];
  const records: unknown[] = new Array(items.length);
  let detailFailed = false;
  let cursor = 0;
  const detailWorker = async () => {
    while (cursor < items.length) {
      const index = cursor++;
      const listing = items[index]!;
      const rawId = listing.id;
      const id = typeof rawId === 'number' ? String(rawId) : gemText(rawId);
      const position = objectRecord(listing.position);
      const title = gemText(listing.aliasPosition) || gemText(position.name);
      if (!id || !title) {
        detailFailed = true;
        continue;
      }
      const brand = objectRecord(listing.brand);
      const brandSlug = gemText(brand.slug) || board;
      const titleSlug = title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
        .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'job';
      const url = 'https://harri.com/' + encodeURIComponent(brandSlug) + '/job/' + encodeURIComponent(id) + '-' + titleSlug;
      const locationItems = Array.isArray(listing.locations) ? listing.locations.map(objectRecord) : [];
      const location = [...new Set(locationItems.map((item) =>
        [gemText(item.city), gemText(item.state), gemText(item.country)].filter(Boolean).join(', ')
      ).filter(Boolean))].join('; ');
      let description = '';
      let employmentType: string | undefined;
      let workMode = '';
      try {
        const response = await getJson('https://gateway.harri.com/core-reader/api/v1/profile/job/' + encodeURIComponent(id));
        const data = objectRecord(response.data);
        const detail = objectRecord(data.job);
        if (!Object.keys(detail).length) {
          detailFailed = true;
        } else if (detail.deleted === true || gemText(detail.status) !== 'PUBLISHED') {
          continue;
        } else {
          description = gustoHtmlText(gemText(detail.description));
          const codes = Array.isArray(detail.Timing)
            ? detail.Timing.map((item) => gemText(objectRecord(item).code).toUpperCase())
            : [];
          const schedules = codes.filter((code) => code === 'FULL_TIME' || code === 'PART_TIME');
          if (codes.includes('FULLY_REMOTE')) workMode = 'remote';
          else if (codes.includes('HYBRID_REMOTE')) workMode = 'hybrid';
          if (schedules.length === 1) employmentType = schedules[0] === 'FULL_TIME' ? 'full_time' : 'part_time';
          if (!description) detailFailed = true;
        }
      } catch {
        detailFailed = true;
      }
      records[index] = {
        externalId: id,
        title,
        company: source.name,
        location: location || undefined,
        remote: workMode === 'remote' || /remote/i.test(location),
        description: description || title,
        employmentType,
        url,
        datePosted: gemText(listing.publishTime) || undefined,
      };
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, items.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, records.filter(Boolean), {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
  return partial || detailFailed ? { vacancies, partial: true } : vacancies;
}

interface NeogovListingLink {
  readonly id: string;
  readonly title: string;
  readonly url: string;
}

function neogovListingLinks(html: string, base: URL): NeogovListingLink[] {
  const links = new Map<string, NeogovListingLink>();
  for (const match of html.matchAll(/<li\b[^>]*class=["'][^"']*\blist-item\b[^"']*["'][^>]*>[\s\S]*?<\/li\s*>/gi)) {
    const card = match[0];
    const opening = /<li\b[^>]*>/i.exec(card)?.[0] ?? '';
    const id = /\bdata-job-id=["']([0-9]+)["']/i.exec(opening)?.[1] ?? '';
    const anchorOpening = /<a\b[^>]*\bclass=["'][^"']*\bitem-details-link\b[^"']*["'][^>]*>/i.exec(card)?.[0] ?? '';
    const href = /\bhref\s*=\s*["']([^"']+)["']/i.exec(anchorOpening)?.[1]?.replace(/&amp;/gi, '&') ?? '';
    if (!id || !href || links.has(id)) continue;
    try {
      const url = new URL(href, base);
      if (url.protocol !== 'https:' || url.hostname.toLowerCase() !== base.hostname.toLowerCase()) continue;
      const start = card.indexOf(anchorOpening) + anchorOpening.length;
      const end = card.indexOf('</a', start);
      const title = end >= start ? gustoHtmlText(card.slice(start, end)) : '';
      if (title) links.set(id, { id, title, url: url.toString() });
    } catch {
      continue;
    }
  }
  return [...links.values()];
}

function neogovFallbackPosting(html: string, fallbackTitle: string) {
  const opening = /<div\b(?=[^>]*\bid=["']details-info["'])[^>]*>/i.exec(html);
  const section = opening ? elementInnerHtml(html, 'div', opening)?.content ?? '' : '';
  const title = gustoHtmlText(/<h1\b[^>]*>([\s\S]*?)<\/h1\s*>/i.exec(html)?.[1] ?? '') || fallbackTitle;
  const description = gustoHtmlText(section);
  if (!title) return undefined;
  return { title, company: '', description: description || title, location: '', remote: /remote/i.test(title), datePosted: '' };
}

let paradoxRequestQueue: Promise<void> = Promise.resolve();
let paradoxNextRequestAt = 0;

async function paceParadoxRequest(deps: MultiSourceFetcherDeps): Promise<void> {
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? defaultSleep;
  const queued = paradoxRequestQueue.then(async () => {
    const delay = Math.max(0, paradoxNextRequestAt - now());
    if (delay > 0) await sleep(delay);
    paradoxNextRequestAt = now() + 700;
  });
  paradoxRequestQueue = queued.then(() => undefined, () => undefined);
  await queued;
}

async function fetchParadoxBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  const [host = '', site = ''] = board.toLowerCase().split('/');
  if (!/^[a-z0-9.-]+\.paradox\.ai$/.test(host) || !/^[a-z0-9_.-]+$/.test(site)) {
    throw new Error('paradox: board must be <host>.paradox.ai/<site>');
  }
  const target = new URL(source.targetUrl);
  if (target.protocol !== 'https:' || target.hostname.toLowerCase() !== host ||
      target.pathname !== '/api/job-list-site-ui/search-job') {
    throw new Error('paradox: unexpected listing endpoint');
  }
  const pageSize = 100;
  const maxPages = 300;
  const postings = new Map<string, { id: string; url: string; title: string; location: string; employmentTypes: unknown }>();
  let total: number | undefined;
  let partial = false;
  let complete = false;
  const getJson = async (url: string): Promise<Record<string, unknown>> => {
    await paceParadoxRequest(deps);
    return withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) => {
      const response = await fetch(url, {
        headers: { ...FETCH_HEADERS, Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        signal,
      });
      if (!response.ok) throw unreachableError(response);
      return objectRecord(JSON.parse(await readAtsBody(response)) as unknown);
    });
  };

  for (let page = 1; page <= maxPages; page += 1) {
    const url = new URL(target);
    url.searchParams.set('compsite_slug', site);
    url.searchParams.set('limit', String(pageSize));
    url.searchParams.set('page', String(page));
    let response: Record<string, unknown>;
    try {
      response = await getJson(url.toString());
    } catch (error: unknown) {
      if (page === 1) throw error;
      partial = true;
      break;
    }
    const success = response.success === true;
    const declared = Number(response.total_jobs);
    if (!success || !Array.isArray(response.jobs) || !Number.isFinite(declared) || declared < 0) {
      if (page === 1) throw new Error('paradox: invalid listing response');
      partial = true;
      break;
    }
    if (total === undefined) total = declared;
    else if (total !== declared) {
      partial = true;
      break;
    }
    const rows = response.jobs.map(objectRecord);
    for (const row of rows) {
      const rawApplyUrl = gemText(row.original_apply_url);
      const title = gemText(row.job_title);
      const locations = Array.isArray(row.location_name)
        ? row.location_name.map(gemText).filter(Boolean)
        : typeof row.location_name === 'string' ? [row.location_name] : [];
      let id = '';
      let urlValue = '';
      try {
        const candidate = new URL(rawApplyUrl);
        const expectedPath = '/co/' + site + '/Job';
        if (candidate.protocol === 'https:' && candidate.hostname.toLowerCase() === host && candidate.pathname.toLowerCase() === expectedPath.toLowerCase()) {
          id = candidate.searchParams.get('job_id') || '';
          urlValue = candidate.toString();
        }
      } catch {
        id = '';
      }
      if (!id || !title) {
        partial = true;
        continue;
      }
      if (!postings.has(id)) postings.set(id, {
        id,
        url: urlValue,
        title,
        location: [...new Set(locations)].join('; '),
        employmentTypes: row.employment_types,
      });
    }
    if (rows.length < pageSize || postings.size >= declared) {
      complete = postings.size === declared;
      if (!complete) partial = true;
      break;
    }
    if (page === maxPages) partial = true;
  }
  if (!complete) partial = true;

  const items = [...postings.values()];
  const records: unknown[] = new Array(items.length);
  let detailFailed = false;
  let cursor = 0;
  const detailWorker = async () => {
    while (cursor < items.length) {
      const index = cursor++;
      const item = items[index]!;
      const url = new URL('https://' + host + '/api/job-posting/get_widget_extra_settings');
      url.searchParams.set('compsite_slug', site);
      url.searchParams.set('job_id', item.id);
      try {
        const detail = await getJson(url.toString());
        const job = objectRecord(detail.job);
        const description = gustoHtmlText(gemText(job.description));
        if (job.deleted === true || (gemText(job.status) && gemText(job.status) !== 'PUBLISHED')) continue;
        if (!description) {
          detailFailed = true;
          continue;
        }
        let employmentType: string | undefined;
        const rawTypes = Array.isArray(item.employmentTypes)
          ? item.employmentTypes.map(gemText)
          : typeof item.employmentTypes === 'string' ? [item.employmentTypes] : [];
        const normalized = rawTypes.map((value) => value.toLowerCase());
        if (normalized.length === 1 && /full/.test(normalized[0]!)) employmentType = 'full_time';
        else if (normalized.length === 1 && /part/.test(normalized[0]!)) employmentType = 'part_time';
        else if (normalized.some((value) => /contract|temporary|intern/.test(value))) employmentType = 'contract';
        records[index] = {
          externalId: item.id,
          title: gemText(job.name) || item.title,
          company: source.name,
          location: item.location || undefined,
          remote: /remote/i.test(item.location),
          description,
          employmentType,
          url: item.url,
        };
      } catch {
        detailFailed = true;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, items.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, records.filter(Boolean), {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
  return partial || detailFailed ? { vacancies, partial: true } : vacancies;
}

async function fetchNeogovBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  const [domain = '', agency = ''] = board.toLowerCase().split('/');
  if (!/^(?:governmentjobs\.com|schooljobs\.com)$/.test(domain) || !/^[a-z0-9][a-z0-9-]*$/i.test(agency)) {
    throw new Error('neogov: board must be <governmentjobs.com|schooljobs.com>/<agency>');
  }
  const host = 'www.' + domain;
  const base = new URL('https://' + host + '/');
  const target = new URL(source.targetUrl);
  const expectedPath = '/careers/home/index';
  if (target.protocol !== 'https:' || target.hostname.toLowerCase() !== host || target.pathname !== expectedPath) {
    throw new Error('neogov: unexpected listing endpoint');
  }
  const expectedAgency = target.searchParams.get('agency');
  if (expectedAgency?.toLowerCase() !== agency) throw new Error('neogov: source agency does not match board');

  const links = new Map<string, NeogovListingLink>();
  const maxPages = 100;
  let expectedCount: number | undefined;
  let partial = false;
  let listingComplete = false;
  for (let page = 1; page <= maxPages; page += 1) {
    const url = new URL(target);
    url.searchParams.set('page', String(page));
    let html: string;
    try {
      html = await withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) => {
        const response = await fetch(url.toString(), {
          headers: {
            ...FETCH_HEADERS,
            Accept: 'text/html,application/xhtml+xml',
            'X-Requested-With': 'XMLHttpRequest',
            Referer: 'https://' + host + '/careers/' + encodeURIComponent(agency),
          },
          signal,
        });
        if (!response.ok) throw unreachableError(response);
        return response.text();
      });
    } catch (error: unknown) {
      if (page === 1) throw error;
      partial = true;
      break;
    }
    const rawCount = /<[^>]*\bid=["']job-postings-number["'][^>]*>([\s\S]*?)<\/[^>]+>/i.exec(html)?.[1] ?? '';
    const countDigits = rawCount.replace(/<[^>]*>/g, '').match(/[0-9][0-9,]*/)?.[0];
    const count = countDigits ? Number(countDigits.replace(/,/g, '')) : undefined;
    if (count !== undefined && Number.isFinite(count)) {
      if (expectedCount === undefined) expectedCount = count;
      else if (expectedCount !== count) {
        partial = true;
        break;
      }
    }
    const before = links.size;
    for (const link of neogovListingLinks(html, base)) {
      if (!links.has(link.id)) links.set(link.id, link);
    }
    if (expectedCount !== undefined && links.size >= expectedCount) {
      listingComplete = links.size === expectedCount;
      if (!listingComplete) partial = true;
      break;
    }
    if (links.size === before) {
      if (expectedCount === undefined && page === 1 && /no current openings|no jobs found/i.test(html)) {
        listingComplete = true;
      } else {
        partial = true;
      }
      break;
    }
    if (page === maxPages) partial = true;
  }
  if (!listingComplete) partial = true;

  const items = [...links.values()].slice(0, 5_000);
  if (links.size > items.length) partial = true;
  const records: unknown[] = new Array(items.length);
  let detailFailed = false;
  let cursor = 0;
  const detailWorker = async () => {
    while (cursor < items.length) {
      const index = cursor++;
      const link = items[index]!;
      try {
        const html = await fetchAtsHtmlPage(link.url, deps);
        const structured = readJsonLdPostings(html)[0] ?? neogovFallbackPosting(html, link.title);
        if (!structured?.title) {
          detailFailed = true;
          continue;
        }
        const description = structured.description || link.title;
        if (!structured.description) detailFailed = true;
        records[index] = {
          externalId: link.id,
          title: structured.title || link.title,
          company: source.name,
          location: structured.location || undefined,
          remote: structured.remote === true || /remote/i.test(structured.location || ''),
          description,
          url: link.url,
          datePosted: structured.datePosted || undefined,
        };
      } catch {
        detailFailed = true;
        records[index] = {
          externalId: link.id,
          title: link.title,
          company: source.name,
          description: link.title,
          url: link.url,
        };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(2, items.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, records.filter(Boolean), {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
  return partial || detailFailed ? { vacancies, partial: true } : vacancies;
}

async function fetchPyjamahrBoard(
  source: VacancySourceConfig,
  board: string,
  _deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(board)) throw new Error('pyjamahr: invalid tenant slug');
  const target = new URL(source.targetUrl);
  if (target.protocol !== 'https:' || target.hostname.toLowerCase() !== 'api.pyjamahr.com' ||
      target.pathname !== '/api/career/jobs/' || target.searchParams.get('company_slug') !== board) {
    throw new Error('pyjamahr: unexpected listing endpoint');
  }

  let next = target.toString();
  const items = new Map<string, Record<string, unknown>>();
  let partial = false;
  let complete = false;
  const maxPages = 500;
  for (let page = 0; page < maxPages && next; page += 1) {
    const current = new URL(next);
    if (current.protocol !== 'https:' || current.hostname.toLowerCase() !== 'api.pyjamahr.com' ||
        current.pathname !== '/api/career/jobs/') {
      partial = true;
      break;
    }
    let response: Record<string, unknown>;
    try {
      response = await withRequestTimeout(JSON_SOURCE_TIMEOUT_MS, async (signal) => {
        const res = await fetch(current.toString(), {
          headers: { ...FETCH_HEADERS, Accept: 'application/json' },
          signal,
        });
        if (!res.ok) throw unreachableError(res);
        return objectRecord(JSON.parse(await readAtsBody(res)) as unknown);
      });
    } catch (error: unknown) {
      if (page === 0) throw error;
      partial = true;
      break;
    }
    if (!Array.isArray(response.results)) {
      if (page === 0) throw new Error('pyjamahr: results array missing');
      partial = true;
      break;
    }
    let added = 0;
    for (const raw of response.results) {
      const item = objectRecord(raw);
      const rawId = item.id;
      const id = typeof rawId === 'number' ? String(rawId) : gemText(rawId);
      if (!id || items.has(id)) {
        partial = true;
        continue;
      }
      items.set(id, item);
      added += 1;
    }
    const rawNext = gemText(response.next);
    if (!rawNext) {
      complete = true;
      break;
    }
    if (added === 0) {
      partial = true;
      break;
    }
    next = new URL(rawNext, current).toString();
    if (page === maxPages - 1) partial = true;
  }
  if (!complete) partial = true;

  const entries = [...items.entries()];
  const records: unknown[] = new Array(entries.length);
  let detailFailed = false;
  let cursor = 0;
  const detailWorker = async () => {
    while (cursor < entries.length) {
      const index = cursor++;
      const [id, listing] = entries[index]!;
      const slug = gemText(listing.slug);
      const title = gemText(listing.title);
      if (!slug || !title) {
        partial = true;
        continue;
      }
      const detailUrl = 'https://api.pyjamahr.com/api/career/jobs/' + encodeURIComponent(id) + '/?company_slug=' + encodeURIComponent(board);
      let detail: Record<string, unknown> = {};
      try {
        detail = await withRequestTimeout(JSON_SOURCE_TIMEOUT_MS, async (signal) => {
          const res = await fetch(detailUrl, { headers: { ...FETCH_HEADERS, Accept: 'application/json' }, signal });
          if (!res.ok) throw unreachableError(res);
          return objectRecord(JSON.parse(await readAtsBody(res)) as unknown);
        });
      } catch {
        detailFailed = true;
      }
      const location = gemText(listing.location);
      const workplace = gemText(detail.workplace_type).toLowerCase();
      const rawJobType = gemText(detail.job_type).toLowerCase();
      const employmentType =
        /full[_ -]?time/.test(rawJobType) ? 'full_time'
          : /part[_ -]?time/.test(rawJobType) ? 'part_time'
            : /contract|temporary|freelance/.test(rawJobType) ? 'contract'
              : /intern/.test(rawJobType) ? 'internship'
                : undefined;
      const description = gustoHtmlText(gemText(detail.description));
      if (!description) detailFailed = true;
      records[index] = {
        externalId: id,
        title,
        company: source.name,
        location: location || undefined,
        remote: detail.remote === true || /remote/i.test(workplace) || /remote/i.test(location),
        description: description || title,
        employmentType,
        url: 'https://jobs.pyjamahr.com/' + encodeURIComponent(board) + '/' + encodeURIComponent(slug),
        datePosted: gemText(detail.created_at) || undefined,
      };
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, entries.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, records.filter(Boolean), {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
  return partial || detailFailed ? { vacancies, partial: true } : vacancies;
}

async function fetchLivehireBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9][a-z0-9_-]*$/i.test(board)) throw new Error('livehire: invalid segment code');
  const target = new URL(source.targetUrl);
  if (target.protocol !== 'https:' || target.hostname.toLowerCase() !== 'www.livehire.com' ||
      target.pathname !== '/careers-api/talent-job-search') {
    throw new Error('livehire: unexpected search endpoint');
  }

  const pageSize = 100;
  const maxPages = 50;
  const postings = new Map<string, Record<string, unknown>>();
  let total: number | undefined;
  let partial = false;
  let complete = false;
  for (let page = 1; page <= maxPages; page += 1) {
    let response: Record<string, unknown>;
    try {
      response = await withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) => {
        const res = await fetch(target.toString(), {
          method: 'POST',
          headers: { ...FETCH_HEADERS, Accept: 'application/json', 'Content-Type': 'application/json' },
          body: JSON.stringify({
            keywords: null,
            categories: [],
            segmentCodes: [board],
            workTypes: [],
            flexibleWorkOptions: [],
            page,
            pageSize,
          }),
          signal,
        });
        if (!res.ok) throw unreachableError(res);
        return objectRecord(JSON.parse(await readAtsBody(res)) as unknown);
      });
    } catch (error: unknown) {
      if (page === 1) throw error;
      partial = true;
      break;
    }
    const declared = Number(response.totalCount);
    if (!Array.isArray(response.jobs) || !Number.isFinite(declared) || declared < 0 ||
        typeof response.hasMoreResults !== 'boolean') {
      if (page === 1) throw new Error('livehire: incomplete search response');
      partial = true;
      break;
    }
    if (total === undefined) total = declared;
    else if (total !== declared) {
      partial = true;
      break;
    }
    const rows = response.jobs.map(objectRecord);
    let added = 0;
    for (const row of rows) {
      const segment = gemText(row.segmentCode);
      const urlCode = gemText(row.urlCode);
      const advert = gemText(row.advertUrlCode);
      const id = [segment, urlCode, advert].join('_');
      if (!segment || !urlCode || !advert || postings.has(id) || row.internalOnly === true) {
        partial ||= !row.internalOnly;
        continue;
      }
      postings.set(id, row);
      added += 1;
    }
    if (!response.hasMoreResults) {
      complete = postings.size === declared;
      if (!complete) partial = true;
      break;
    }
    if (added === 0) {
      partial = true;
      break;
    }
    if (page === maxPages) partial = true;
  }
  if (!complete) partial = true;

  const items = [...postings.entries()];
  const records: unknown[] = new Array(items.length);
  let detailFailed = false;
  let cursor = 0;
  const detailWorker = async () => {
    while (cursor < items.length) {
      const index = cursor++;
      const [id, listing] = items[index]!;
      const segment = gemText(listing.segmentCode);
      const urlCode = gemText(listing.urlCode);
      const advert = gemText(listing.advertUrlCode);
      const slug = gemText(listing.seoSlug) || gemText(listing.roleName).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      const url = 'https://www.livehire.com/careers/' + encodeURIComponent(segment) +
        '/job/' + encodeURIComponent(urlCode) + '/' + encodeURIComponent(advert) + '/' + encodeURIComponent(slug);
      const known = deps.getKnownVacancy?.(id);
      let detail: Record<string, unknown> = {};
      if (!known) {
        try {
          detail = await withRequestTimeout(JSON_SOURCE_TIMEOUT_MS, async (signal) => {
            const response = await fetch('https://www.livehire.com/careers-api/job/' +
              encodeURIComponent(segment) + '/' + encodeURIComponent(urlCode) + '/' + encodeURIComponent(advert), {
              headers: { ...FETCH_HEADERS, Accept: 'application/json' },
              signal,
            });
            if (!response.ok) throw unreachableError(response);
            return objectRecord(JSON.parse(await readAtsBody(response)) as unknown);
          });
        } catch {
          detailFailed = true;
        }
      }
      const location = gemText(detail.physicalLocation) || gemText(listing.physicalLocation);
      const workMode = gemText(detail.flexibleWorkOption) || gemText(listing.flexibleWorkOption);
      const workType = gemText(detail.workType) || gemText(listing.workType);
      const salaryType = gemText(detail.salaryType);
      const minimum = Number(detail.minSalary);
      const maximum = Number(detail.maxSalary);
      const salaryRange = Number.isFinite(minimum) && Number.isFinite(maximum) && minimum > 0 && maximum >= minimum
        ? { min: minimum, max: maximum, currency: gemText(detail.currencyIsoCode), period: salaryType }
        : undefined;
      const employment = workType.toLowerCase();
      const employmentType =
        /full/.test(employment) ? 'full_time'
          : /part/.test(employment) ? 'part_time'
            : /contract|temporary|freelance/.test(employment) ? 'contract'
              : /intern/.test(employment) ? 'internship'
                : undefined;
      const detailDescription = gemText(detail.descriptionHtml);
      const description = known?.description || gustoHtmlText(detailDescription) || gemText(listing.summary) || gemText(listing.roleName);
      if (!detailDescription && !known?.description) detailFailed = true;
      records[index] = {
        externalId: id,
        title: gemText(detail.roleName) || gemText(listing.roleName),
        company: source.name,
        location: location || undefined,
        remote: /remote/i.test(workMode) || /remote/i.test(location),
        description,
        employmentType,
        url,
        datePosted: gemText(listing.postedFrom) || undefined,
        salary: salaryRange,
      };
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, items.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, records.filter(Boolean), {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
  return partial || detailFailed ? { vacancies, partial: true } : vacancies;
}

async function fetchHirehiveBoard(
  source: VacancySourceConfig,
  board: string,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(board)) throw new Error('hirehive: invalid tenant slug');
  const host = board.toLowerCase() + '.hirehive.com';
  const target = new URL(source.targetUrl);
  if (target.protocol !== 'https:' || target.hostname.toLowerCase() !== host || target.pathname !== '/api/v2/jobs') {
    throw new Error('hirehive: unexpected listing URL');
  }
  const pageSize = 100;
  const maxPages = 500;
  const records: unknown[] = [];
  const seen = new Set<string>();
  let total: number | undefined;
  let partial = false;
  let complete = false;
  for (let page = 1; page <= maxPages; page += 1) {
    const url = new URL(target);
    url.searchParams.set('page', String(page));
    url.searchParams.set('page_size', String(pageSize));
    let response: Record<string, unknown>;
    try {
      response = await withRequestTimeout(JSON_SOURCE_TIMEOUT_MS, async (signal) => {
        const res = await fetch(url.toString(), {
          headers: { ...FETCH_HEADERS, Accept: 'application/json' },
          signal,
        });
        if (!res.ok) throw unreachableError(res);
        return objectRecord(JSON.parse(await readAtsBody(res)) as unknown);
      });
    } catch (error: unknown) {
      if (page === 1) throw error;
      partial = true;
      break;
    }
    const meta = objectRecord(response.meta);
    const declared = Number(meta.total_items);
    if (!Array.isArray(response.items) || !Number.isFinite(declared) || declared < 0 ||
        typeof meta.has_next_page !== 'boolean') {
      if (page === 1) throw new Error('hirehive: incomplete page envelope');
      partial = true;
      break;
    }
    if (total === undefined) total = declared;
    else if (total !== declared) {
      partial = true;
      break;
    }
    const items = response.items.map(objectRecord);
    for (const item of items) {
      const id = gemText(item.id);
      const title = gemText(item.title);
      const hostedUrl = gemText(item.hosted_url);
      if (!id || !title || seen.has(id)) {
        partial = true;
        continue;
      }
      let urlValue = '';
      try {
        const candidate = new URL(hostedUrl);
        if (candidate.protocol === 'https:' && candidate.hostname.toLowerCase() === host) urlValue = candidate.toString();
      } catch {
        urlValue = '';
      }
      if (!urlValue) {
        partial = true;
        continue;
      }
      seen.add(id);
      const description = objectRecord(item.description);
      const country = objectRecord(item.country);
      const type = objectRecord(item.type);
      const experience = objectRecord(item.experience);
      const jobType = gemText(type.type);
      const normalizedType =
        jobType === 'FullTime' ? 'full_time'
          : jobType === 'PartTime' ? 'part_time'
            : ['Contract', 'Temporary', 'Freelance'].includes(jobType) ? 'contract'
              : jobType === 'Internship' ? 'internship'
                : jobType === 'Fellowship' ? 'fellowship'
                  : undefined;
      records.push({
        externalId: id,
        title,
        company: source.name,
        location: [gemText(item.location), gemText(item.state_code), gemText(country.name)].filter(Boolean).join(', '),
        remote: /remote/i.test(gemText(item.location)),
        description: gemText(description.html) || gemText(description.text) || title,
        employmentType: normalizedType,
        url: urlValue,
        datePosted: gemText(item.published_date) || undefined,
        experienceLevel: gemText(experience.type) || undefined,
      });
    }
    if (items.length === 0 && seen.size < declared) {
      partial = true;
      break;
    }
    if (seen.size >= declared) {
      complete = seen.size === declared;
      if (!complete) partial = true;
      break;
    }
    if (meta.has_next_page === false) {
      partial = true;
      break;
    }
    if (page === maxPages) partial = true;
  }
  if (!complete) partial = true;
  const vacancies = normalizeJsonSource(source.id, records, {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
  return partial ? { vacancies, partial: true } : vacancies;
}

async function fetchWorkableMarketplaceBoard(
  source: VacancySourceConfig,
  board: string,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[A-Za-z0-9]+$/.test(board)) throw new Error('workablemarketplace: invalid company hash');
  const target = new URL(source.targetUrl);
  const expectedPath = '/api/v1/companies/' + encodeURIComponent(board);
  if (target.protocol !== 'https:' || target.hostname.toLowerCase() !== 'jobs.workable.com' || target.pathname !== expectedPath) {
    throw new Error('workablemarketplace: unexpected company endpoint');
  }

  const jobs = new Map<string, Record<string, unknown>>();
  let token = '';
  let partial = false;
  let complete = false;
  const maxPages = 100;
  for (let page = 0; page < maxPages; page += 1) {
    const url = new URL(target);
    if (token) url.searchParams.set('pageToken', token);
    let response: Record<string, unknown>;
    try {
      response = await withRequestTimeout(JSON_SOURCE_TIMEOUT_MS, async (signal) => {
        const res = await fetch(url.toString(), {
          headers: { ...FETCH_HEADERS, Accept: 'application/json' },
          signal,
        });
        if (!res.ok) throw unreachableError(res);
        return objectRecord(JSON.parse(await readAtsBody(res)) as unknown);
      });
    } catch (error: unknown) {
      if (page === 0) throw error;
      partial = true;
      break;
    }
    if (!Array.isArray(response.jobs)) {
      if (page === 0) throw new Error('workablemarketplace: jobs array missing');
      partial = true;
      break;
    }
    let added = 0;
    for (const raw of response.jobs) {
      const job = objectRecord(raw);
      const id = gemText(job.id);
      if (!id || jobs.has(id)) continue;
      jobs.set(id, job);
      added += 1;
    }
    const next = gemText(response.nextPageToken);
    if (!next) {
      complete = true;
      break;
    }
    if (added === 0) {
      partial = true;
      break;
    }
    token = next;
    if (page === maxPages - 1) partial = true;
  }
  if (!complete) partial = true;

  const records = [...jobs.values()]
    .filter((job) => gemText(job.state) === 'published')
    .map((job) => {
      const location = objectRecord(job.location);
      const workplace = gemText(job.workplace).toLowerCase();
      const rawType = gemText(job.employmentType).toLowerCase();
      const employmentType =
        /full[ -]?time/.test(rawType) ? 'full_time'
          : /part[ -]?time/.test(rawType) ? 'part_time'
            : /intern/.test(rawType) ? 'internship'
              : /contract|temporary|freelance/.test(rawType) ? 'contract'
                : undefined;
      return {
        externalId: gemText(job.id),
        title: gemText(job.title),
        company: source.name,
        location: [gemText(location.city), gemText(location.countryName)].filter(Boolean).join(', ') || undefined,
        remote: workplace === 'remote',
        description: gemText(job.description) || gemText(job.title),
        employmentType,
        url: gemText(job.url),
        datePosted: gemText(job.created) || undefined,
      };
    })
    .filter((job) => job.externalId && job.title && /^https:\/\//i.test(job.url));
  const vacancies = normalizeJsonSource(source.id, records, {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
  return partial ? { vacancies, partial: true } : vacancies;
}

async function fetchTalentclueBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-f0-9]{32}$/i.test(board)) throw new Error('talentclue: board must be a 32-hex client id');
  const filter = 'eyJjZGVmIjpmYWxzZSwiY2xvc2VkSm9ic09mVGhlTGFzdE1vbnRocyI6IjEyIiwiY29udHJhY3QiOmZhbHNlLCJjb3VudHJpZXMiOm51bGwsImRlcGFydG1lbnQiOltdLCJpbmNsdWRlT25seUNsb3NlZEpvYnMiOmZhbHNlLCJpbmR1c3RyeSI6W10sImxhbmciOiJlcyIsIm9wIjoxLCJwb3NpdGlvbiI6W10sInByb3ZpbmNlcyI6W10sInNob3dBcmNoaXZlZEpvYnMiOmZhbHNlLCJzdWJzIjoiMSJ9';
  const endpoint = 'https://api.talentclue.com/jswidget-ajax/jswidget/jobs/' + board.toLowerCase() + '/' + filter;
  const target = new URL(source.targetUrl);
  if (target.protocol !== 'https:' || target.hostname.toLowerCase() !== 'api.talentclue.com' || target.pathname !== new URL(endpoint).pathname) {
    throw new Error('talentclue: unexpected public jobs endpoint');
  }

  await paceTalentclueRequest({ sleep: deps.sleep, now: deps.now });
  const response = await withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) => {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { ...FETCH_HEADERS, Accept: 'application/json', 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
      body: '{}',
      signal,
    });
    if (!res.ok) throw unreachableError(res);
    return objectRecord(JSON.parse(await readAtsBody(res)) as unknown);
  });
  const rawJobs = response.jobs;
  let listed: Array<[string, Record<string, unknown>]> = [];
  if (Array.isArray(rawJobs)) {
    if (rawJobs.length > 0) throw new Error('talentclue: unexpected array jobs payload');
  } else if (rawJobs && typeof rawJobs === 'object') {
    listed = Object.entries(rawJobs as Record<string, unknown>).map(([id, value]) => [id, objectRecord(value)]);
  } else {
    throw new Error('talentclue: jobs payload missing');
  }

  let partial = false;
  let newHydrated = 0;
  const maxNewDetails = 5;
  const records: unknown[] = [];
  for (const [id, job] of listed) {
    if (gemText(job.is_archived) === '1') continue;
    if (!/^[0-9]+$/.test(id)) {
      partial = true;
      continue;
    }
    const rawUrl = gemText(job.url);
    let url = '';
    try {
      const candidate = new URL(rawUrl);
      if ((candidate.protocol === 'https:' || candidate.protocol === 'http:') &&
          candidate.hostname.toLowerCase().endsWith('.talentclue.com')) {
        candidate.protocol = 'https:';
        candidate.hash = '';
        url = candidate.toString();
      }
    } catch {
      url = '';
    }
    if (!url) {
      partial = true;
      continue;
    }
    const city = gemText(job.city);
    const province = gemText(job.province_label);
    const country = gemText(job.country_label);
    const location = [city, province && province.toLowerCase() !== city.toLowerCase() ? province : '', country]
      .filter(Boolean).join(', ');
    const modality = gemText(job.work_modality).toLowerCase();
    const contract = gemText(job.contract_label).toLowerCase();
    const shift = gemText(job.shift_label).toLowerCase();
    const employmentType =
      ['beca', 'formativo de prácticas', 'prácticas', 'practicas'].includes(contract) ? 'internship'
        : ['contratista/freelance', 'freelance'].includes(contract) ? 'contract'
          : ['jornada completa'].includes(shift) ? 'full_time'
            : ['jornada parcial'].includes(shift) ? 'part_time'
              : undefined;
    const company = gemText(job.subgroup) || source.name;
    const known = deps.getKnownVacancy?.(id);
    let description = known?.description || '';
    if (!known) {
      if (newHydrated >= maxNewDetails) {
        partial = true;
        continue;
      }
      newHydrated += 1;
      await paceTalentclueRequest({ sleep: deps.sleep, now: deps.now });
      try {
        const html = await fetchAtsHtmlPage(url, deps);
        const opening = /<([a-z][a-z0-9]*)\b(?=[^>]*\bclass=["'][^"']*\bjob-description\b[^"']*["'])[^>]*>/i.exec(html);
        const content = opening ? elementInnerHtml(html, opening[1]!, opening)?.content ?? '' : '';
        description = gustoHtmlText(content);
      } catch {
        description = '';
      }
      if (!description) {
        partial = true;
        continue;
      }
    }
    const seconds = Number(job.post_date_timestamp);
    records.push({
      externalId: id,
      title: gemText(job.title) || known?.title || '',
      company: company || known?.company || source.name,
      location: location || known?.location || undefined,
      remote: ['en remoto', 'remoto', 'teletrabajo'].includes(modality) || known?.isRemote === true,
      description,
      employmentType: employmentType || known?.employmentType,
      url,
      datePosted: Number.isFinite(seconds) && seconds > 0
        ? new Date(seconds * 1000).toISOString()
        : known?.publishedAt,
    });
  }
  const vacancies = normalizeJsonSource(source.id, records, {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
  return partial ? { vacancies, partial: true } : vacancies;
}

async function fetchTalentstormBoard(
  source: VacancySourceConfig,
  board: string,
): Promise<UnifiedVacancy[]> {
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(board)) throw new Error('talentstorm: invalid tenant slug');
  const target = new URL(source.targetUrl);
  const expectedPath = '/api/v1/joboffers/basic/' + encodeURIComponent(board);
  if (target.protocol !== 'https:' || target.hostname.toLowerCase() !== 'api.talentstorm.de' ||
      target.pathname !== expectedPath) throw new Error('talentstorm: unexpected offers endpoint');

  const response = await withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) => {
    const res = await fetch(target.toString(), {
      headers: { ...FETCH_HEADERS, Accept: 'application/json', Origin: 'https://' + board + '.talentstorm.de' },
      signal,
    });
    if (!res.ok) throw unreachableError(res);
    return JSON.parse(await readAtsBody(res)) as unknown;
  });
  if (!Array.isArray(response)) throw new Error('talentstorm: offer list missing');
  const records = response.map(objectRecord).flatMap((offer) => {
    if (offer.IsPublished !== true || Number(offer.IDJobtype) === 6) return [];
    const rawId = offer.ID;
    const id = typeof rawId === 'number' ? String(rawId) : gemText(rawId);
    const slug = gemText(offer.Slug);
    const title = gemText(offer.Label);
    if (!id || !slug || !title) return [];
    const workplace = Array.isArray(offer.jobofferLocations)
      ? offer.jobofferLocations.map(objectRecord)
      : [];
    const locations = workplace.map((entry) => {
      const location = objectRecord(entry.location);
      const country = objectRecord(location.country);
      return [gemText(location.city), gemText(location.region), gemText(country.abbreviation2)]
        .filter(Boolean).join(', ');
    }).filter(Boolean);
    const employment = objectRecord(offer.Employment);
    const code = gemText(employment.code).toLowerCase();
    const typeId = Number(offer.IDJobtype);
    const employmentType =
      typeId === 4 ? 'internship'
        : typeId === 7 ? 'contract'
          : typeId === 1 && code === 'ft' ? 'full_time'
            : typeId === 1 && code === 'pt' ? 'part_time'
              : undefined;
    return [{
      externalId: id,
      title,
      company: source.name,
      location: [...new Set(locations)].join('; ') || undefined,
      remote: /remote/i.test(locations.join('; ')),
      description: gustoHtmlText(gemText(offer.Description)) || title,
      employmentType,
      url: 'https://' + board + '.talentstorm.de/stellenangebote/' + encodeURIComponent(slug),
      datePosted: gemText(offer.CreationDate) || undefined,
    }];
  });
  return normalizeJsonSource(source.id, records, {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
}

async function fetchVentionBoard(
  source: VacancySourceConfig,
  board: string,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (board.toLowerCase() !== 'join.ventionteams.com') {
    throw new Error('vention: invalid board host');
  }
  const target = new URL(source.targetUrl);
  if (
    target.protocol !== 'https:' ||
    target.hostname.toLowerCase() !== 'join.ventionteams.com' ||
    target.pathname !== '/api/v2/pages/' ||
    target.searchParams.get('type') !== 'join_vacancy.VacancyPage' ||
    target.searchParams.get('fields') !== '*' ||
    target.searchParams.get('limit') !== '20'
  ) {
    throw new Error('vention: unexpected jobs endpoint');
  }

  const pageSize = 20;
  const maxPages = 1_000;
  let declaredTotal: number | undefined;
  let partial = false;
  let offset = 0;
  let pages = 0;
  const postings: Record<string, unknown>[] = [];

  while (pages < maxPages && (declaredTotal === undefined || offset < declaredTotal)) {
    const pageUrl = new URL(target);
    pageUrl.searchParams.set('offset', String(offset));
    let payload: Record<string, unknown>;
    try {
      payload = await withRequestTimeout(JSON_SOURCE_TIMEOUT_MS, async (signal) => {
        const response = await fetch(pageUrl.toString(), {
          headers: { ...FETCH_HEADERS, Accept: 'application/json' },
          signal,
        });
        if (!response.ok) throw unreachableError(response);
        return objectRecord(JSON.parse(await readAtsBody(response)) as unknown);
      });
    } catch (error) {
      if (pages === 0) throw error;
      partial = true;
      break;
    }

    const meta = objectRecord(payload.meta);
    const total = Number(meta.total_count);
    if (!Array.isArray(payload.items) || !Number.isInteger(total) || total < 0) {
      if (pages === 0) throw new Error('vention: listing metadata missing');
      partial = true;
      break;
    }
    if (declaredTotal === undefined) declaredTotal = total;
    else if (total !== declaredTotal) {
      partial = true;
      break;
    }
    const items = payload.items.map(objectRecord);
    postings.push(...items);
    offset += items.length;
    pages += 1;
    if (offset >= declaredTotal) break;
    if (items.length === 0 || items.length < pageSize) {
      partial = true;
      break;
    }
  }
  if (declaredTotal === undefined) throw new Error('vention: listing total missing');
  if (offset < declaredTotal) partial = true;

  let incompletePosting = false;
  const records = postings.flatMap((posting) => {
    const meta = objectRecord(posting.meta);
    const rawId = posting.id;
    const slug = gemText(meta.slug);
    const externalId = typeof rawId === 'number' ? String(rawId) : gemText(rawId) || slug;
    const title = gemText(posting.title);
    const rawUrl = gemText(meta.html_url) || gemText(posting.html_url);
    let url = '';
    try {
      const candidate = new URL(rawUrl, 'https://join.ventionteams.com');
      if (
        candidate.protocol === 'https:' &&
        candidate.hostname.toLowerCase() === 'join.ventionteams.com'
      ) url = candidate.toString();
    } catch {
      // A listing without a same-host posting URL is incomplete.
    }
    if (!externalId || !title || !url) {
      incompletePosting = true;
      return [];
    }

    const city = objectRecord(posting.city);
    const country = objectRecord(city.country);
    const location = [
      gemText(city.name) || gemText(posting.city),
      gemText(country.name),
    ].filter(Boolean).join(', ');
    const descriptionParts: string[] = [];
    for (const [label, raw] of [
      ['About', posting.about],
      ['Responsibilities', posting.responsibilities],
      ['Requirements', posting.required_skills],
      ['Benefits', posting.benefits],
    ] as const) {
      const value = gustoHtmlText(gemText(raw));
      if (value) descriptionParts.push(label + ': ' + value);
    }
    const description = descriptionParts.join('\n\n');
    if (!description) incompletePosting = true;
    const workFormat = gemText(posting.work_format);
    const employment = gemText(posting.employment_type).toLowerCase();
    const employmentType =
      /full[ -]?time/.test(employment) ? 'full_time'
        : /part[ -]?time/.test(employment) ? 'part_time'
          : /intern/.test(employment) ? 'internship'
            : /contract|temporary/.test(employment) ? 'contract'
              : undefined;
    return [{
      externalId,
      title,
      company: source.name,
      location: location || undefined,
      remote: posting.is_remote === true || /remote|hybrid/i.test(workFormat),
      description: description || title,
      employmentType,
      url,
      datePosted: gemText(meta.first_published_at) || undefined,
    }];
  });

  const vacancies = normalizeJsonSource(source.id, records, {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
  return partial || incompletePosting ? { vacancies, partial: true } : vacancies;
}

async function fetchTalentHrBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(board)) throw new Error('talenthr: invalid tenant slug');
  const target = new URL(source.targetUrl);
  const host = 'jobs.talenthr.io';
  const expectedPath = '/' + encodeURIComponent(board);
  if (target.protocol !== 'https:' || target.hostname.toLowerCase() !== host || target.pathname !== expectedPath) {
    throw new Error('talenthr: unexpected listing URL');
  }
  const html = await fetchAtsHtmlPage(target.toString(), deps);
  const nextData = /<script\b[^>]*\bid=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script\s*>/i.exec(html)?.[1];
  if (!nextData) throw new Error('talenthr: Next.js data missing');
  const root = objectRecord(JSON.parse(nextData) as unknown);
  const pageProps = objectRecord(objectRecord(root.props).pageProps);
  if (!Array.isArray(pageProps.positions)) throw new Error('talenthr: positions listing missing');
  const positions = pageProps.positions.map(objectRecord).slice(0, 5_000);
  let partial = pageProps.positions.length > positions.length;
  let detailFailed = false;
  const records: unknown[] = new Array(positions.length);
  let cursor = 0;
  const detailWorker = async () => {
    while (cursor < positions.length) {
      const index = cursor++;
      const position = positions[index]!;
      const rawId = position.id;
      const id = typeof rawId === 'number' ? String(rawId) : gemText(rawId);
      const slug = gemText(position.slug);
      if (!id || !slug) {
        partial = true;
        continue;
      }
      const url = 'https://' + host + '/' + encodeURIComponent(board) +
        '/' + encodeURIComponent(slug) + '/' + encodeURIComponent(id);
      try {
        const detailHtml = await fetchAtsHtmlPage(url, deps);
        const detailData = /<script\b[^>]*\bid=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script\s*>/i.exec(detailHtml)?.[1];
        if (!detailData) {
          detailFailed = true;
          continue;
        }
        const detailRoot = objectRecord(JSON.parse(detailData) as unknown);
        const props = objectRecord(objectRecord(detailRoot.props).pageProps);
        const job = objectRecord(props.data);
        const title = gemText(job.job_position_title) || slug.replace(/-/g, ' ');
        const location = gemText(job.location_name) || [
          gemText(job.city),
          gemText(job.region),
          gemText(job.country),
        ].filter(Boolean).join(', ');
        const employment = (gemText(job.employment_status_name) || gemText(job.employment_type)).toLowerCase();
        const employmentType =
          /full/.test(employment) ? 'full_time'
            : /part/.test(employment) ? 'part_time'
              : /contract|temporary/.test(employment) ? 'contract'
                : /intern/.test(employment) ? 'internship'
                  : undefined;
        records[index] = {
          externalId: id,
          title,
          company: source.name,
          location: location || undefined,
          remote: job.is_remote === true || /remote/i.test(location),
          description: gemText(job.job_description) || title,
          employmentType,
          url,
          datePosted: gemText(job.publish_date) || gemText(job.created_at) || undefined,
        };
        if (!gemText(job.job_description)) detailFailed = true;
      } catch {
        detailFailed = true;
        records[index] = {
          externalId: id,
          title: gemText(position.title) || slug.replace(/-/g, ' '),
          company: source.name,
          description: gemText(position.title) || slug.replace(/-/g, ' '),
          url,
        };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, positions.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, records.filter(Boolean), {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
  return partial || detailFailed ? { vacancies, partial: true } : vacancies;
}

async function fetchJobspageBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(board)) throw new Error('jobspage: invalid tenant slug');
  const target = new URL(source.targetUrl);
  const host = board.toLowerCase() + '.jobspage.co';
  if (target.protocol !== 'https:' || target.hostname.toLowerCase() !== host || target.pathname !== '/') {
    throw new Error('jobspage: unexpected listing URL');
  }
  const html = await fetchAtsHtmlPage(target.toString(), deps);
  const nextData = /<script\b[^>]*\bid=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script\s*>/i.exec(html)?.[1];
  if (!nextData) throw new Error('jobspage: Next.js data missing');
  const root = objectRecord(JSON.parse(nextData) as unknown);
  const props = objectRecord(root.props);
  const pageProps = objectRecord(props.pageProps);
  if (!Array.isArray(pageProps.jobsData)) throw new Error('jobspage: jobsData missing');
  const postings = pageProps.jobsData.map(objectRecord).filter((posting) => posting.isExpired !== true);
  const records: unknown[] = new Array(postings.length);
  let detailFailed = false;
  let cursor = 0;
  const detailWorker = async () => {
    while (cursor < postings.length) {
      const index = cursor++;
      const posting = postings[index]!;
      const id = gemText(posting.id);
      const title = gemText(posting.jobTitle);
      if (!id || !title) {
        detailFailed = true;
        continue;
      }
      const url = 'https://' + host + '/' + id.replace(/^\/+/, '');
      try {
        const detailHtml = await fetchAtsHtmlPage(url, deps);
        const structured = readJsonLdPostings(detailHtml)[0];
        const city = gemText(posting.city);
        const country = gemText(posting.country);
        const location = [city, country].filter(Boolean).join(', ');
        const remoteLabel = gemText(posting.remoteJob).toLowerCase();
        const employment = gemText(posting.employmentType).toLowerCase();
        const employmentType =
          /full/.test(employment) ? 'full_time'
            : /part/.test(employment) ? 'part_time'
              : /contract|temporary/.test(employment) ? 'contract'
                : /intern/.test(employment) ? 'internship'
                  : undefined;
        const description = structured?.description || '';
        if (!description) detailFailed = true;
        records[index] = {
          externalId: id,
          title: structured?.title || title,
          company: source.name,
          location: structured?.location || location || undefined,
          remote: structured?.remote === true || /remote/.test(remoteLabel) || /remote/i.test(location),
          description: description || title,
          employmentType,
          url,
          datePosted: structured?.datePosted,
        };
      } catch {
        detailFailed = true;
        records[index] = {
          externalId: id,
          title,
          company: source.name,
          location: [gemText(posting.city), gemText(posting.country)].filter(Boolean).join(', ') || undefined,
          remote: /remote/i.test(gemText(posting.remoteJob)),
          description: title,
          employmentType: undefined,
          url,
        };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, postings.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, records.filter(Boolean), {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
  return detailFailed ? { vacancies, partial: true } : vacancies;
}

async function fetchTaleobeBoard(
  source: VacancySourceConfig,
  board: string,
): Promise<UnifiedVacancy[]> {
  const parts = board.split(':');
  const org = parts[0]?.toUpperCase() ?? '';
  const cws = parts[1] ?? '';
  if (parts.length !== 2 || !/^[A-Z0-9_]+$/.test(org) || !/^[0-9]+$/.test(cws)) {
    throw new Error('taleobe: board must be <ORG>:<cws>');
  }
  const target = new URL(source.targetUrl);
  const redirectUrl = 'https://tbe.taleo.net/ats/servlet/Rss?' +
    new URLSearchParams({ org, cws }).toString();
  if (
    target.protocol !== 'https:' ||
    target.hostname.toLowerCase() !== 'tbe.taleo.net' ||
    target.pathname !== '/dispatcher/servlet/DispatcherServlet' ||
    target.searchParams.get('org') !== org ||
    target.searchParams.get('act') !== 'redirectOrg' ||
    target.searchParams.get('redirectUrl') !== redirectUrl
  ) throw new Error('taleobe: unexpected dispatcher URL');
  return fetchTextAtsBoard(source, target.toString(), 'application/rss+xml, application/xml, text/xml');
}

async function fetchEasycruitBoard(
  source: VacancySourceConfig,
  board: string,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(board)) throw new Error('easycruit: invalid tenant slug');
  const host = board.toLowerCase() + '.easycruit.com';
  const target = new URL(source.targetUrl);
  const expectedPath = '/export/xml/vacancy/list.xml';
  if (target.protocol !== 'https:' || target.hostname.toLowerCase() !== host || target.pathname !== expectedPath) {
    throw new Error('easycruit: unexpected list export URL');
  }
  const listXml = await withRequestTimeout(JSON_SOURCE_TIMEOUT_MS, async (signal) => {
    const response = await fetch(target.toString(), {
      headers: { ...FETCH_HEADERS, Accept: 'application/xml, text/xml' },
      signal,
    });
    if (!response.ok) throw unreachableError(response);
    return response.text();
  });
  if (!/<VacancyList(?:\s[^>]*)?>/i.test(listXml)) throw new Error('easycruit: VacancyList missing');

  const items = new Map<string, { id: string; title: string; url: string; dateStart: string; teaser: string }>();
  for (const match of listXml.matchAll(/<Vacancy\b([^>]*)>([\s\S]*?)<\/Vacancy>/gi)) {
    const id = /\bid=["']([^"']+)["']/i.exec(match[1] ?? '')?.[1]?.trim() ?? '';
    if (!id || items.has(id)) continue;
    const body = match[2] ?? '';
    const version = easycruitVersion(body);
    const pageUrl = easycruitDepartments(body)[0]?.url ?? '';
    if (!pageUrl) continue;
    let url = '';
    try {
      const candidate = new URL(pageUrl, 'https://' + host + '/');
      if (candidate.protocol === 'https:') url = candidate.toString();
    } catch {
      continue;
    }
    const dateStart = /\bdate_start=["']([^"']+)["']/i.exec(match[1] ?? '')?.[1] ?? '';
    items.set(id, {
      id,
      title: gethiredXmlTag(version, 'Title'),
      url,
      dateStart,
      teaser: gethiredXmlTag(version, 'Appetizer'),
    });
  }

  const postings = [...items.values()];
  let partial = false;
  const records: unknown[] = new Array(postings.length);
  let cursor = 0;
  let detailFailed = false;
  const detailWorker = async () => {
    while (cursor < postings.length) {
      const index = cursor++;
      const item = postings[index]!;
      try {
        const xml = await withRequestTimeout(JSON_SOURCE_TIMEOUT_MS, async (signal) => {
          const response = await fetch('https://' + host + '/export/xml/vacancy/' + encodeURIComponent(item.id) + '.xml', {
            headers: { ...FETCH_HEADERS, Accept: 'application/xml, text/xml' },
            signal,
          });
          if (!response.ok) throw unreachableError(response);
          return response.text();
        });
        const detail = /<Vacancy\b([^>]*)>([\s\S]*?)<\/Vacancy>/i.exec(xml);
        const detailId = /\bid=["']([^"']+)["']/i.exec(detail?.[1] ?? '')?.[1]?.trim() ?? '';
        if (!detail || detailId !== item.id) {
          detailFailed = true;
          continue;
        }
        const version = easycruitVersion(detail[2] ?? '');
        if (!version) {
          detailFailed = true;
          continue;
        }
        const title = gethiredXmlTag(version, 'Title') || item.title;
        const description = [
          gethiredXmlTag(version, 'Description'),
          gethiredXmlTag(version, 'CandidateProfile'),
          gethiredXmlTag(version, 'JobOffer'),
        ].filter(Boolean).join('\n') || (item.teaser ? '<p>' + item.teaser + '</p>' : '');
        const location = gethiredXmlTag(version, 'Location');
        records[index] = {
          externalId: item.id,
          title,
          company: gethiredXmlTag(version, 'AlternativeCompanyName') || source.name,
          location: location || undefined,
          remote: /remote/i.test(location),
          description: gustoHtmlText(description) || title,
          employmentType: easycruitEmploymentType(gethiredXmlTag(version, 'Categories')),
          url: item.url,
          datePosted: item.dateStart || undefined,
        };
      } catch {
        detailFailed = true;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, postings.length) }, () => detailWorker()));
  if (postings.length === 0 && !/<VacancyList(?:\s[^>]*)?>/i.test(listXml)) partial = true;
  const vacancies = normalizeJsonSource(source.id, records.filter(Boolean), {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
  return partial || detailFailed ? { vacancies, partial: true } : vacancies;
}

let clinchNextRequestAt = 0;
let clinchRequestQueue: Promise<void> = Promise.resolve();

async function paceClinchRequest(deps: MultiSourceFetcherDeps): Promise<void> {
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? defaultSleep;
  const queued = clinchRequestQueue.then(async () => {
    const delay = Math.max(0, clinchNextRequestAt - now());
    if (delay > 0) await sleep(delay);
    clinchNextRequestAt = now() + 1_000;
  });
  clinchRequestQueue = queued.then(() => undefined, () => undefined);
  await queued;
}

interface ConcludisLink {
  readonly id: string;
  readonly title: string;
  readonly url: string;
}

function concludisCount(html: string): number | undefined {
  const summary = /<[^>]*class=["'][^"']*\bstellensum\b[^"']*["'][^>]*>([\s\S]*?)<\/[^>]+>/i.exec(html)?.[1] ?? '';
  const text = gustoHtmlText(summary);
  const count = /([0-9]+)\s+Stellen?\s+gefunden/i.exec(text)?.[1];
  if (count) return Number(count);
  if (/keine offenen Stellen/i.test(text)) return 0;
  return undefined;
}

function concludisLinks(html: string, base: URL): ConcludisLink[] {
  const links = new Map<string, ConcludisLink>();
  for (const opening of html.matchAll(/<([a-z][a-z0-9]*)\b(?=[^>]*\bid=["']line_[^"']+["'])[^>]*>/gi)) {
    const tag = opening[0];
    const onclick = /\bonclick=["']([^"']+)["']/i.exec(tag)?.[1] ?? '';
    const rawUrl = /openJob\(['"]([^'"]+)['"]\)/i.exec(onclick)?.[1]?.replace(/&amp;/gi, '&') ?? '';
    if (!rawUrl) continue;
    try {
      const url = new URL(rawUrl, base);
      if (url.protocol !== 'https:' || url.hostname.toLowerCase() !== base.hostname.toLowerCase()) continue;
      const id = /^\/prj\/shw\/[0-9a-f]+_[0-9]+\/([0-9]+)\//i.exec(url.pathname)?.[1];
      if (!id || links.has(id)) continue;
      const row = elementInnerHtml(html, opening[1]!, opening)?.content ?? '';
      const titleHtml = /<[^>]*class=["'][^"']*\bstellenlink\b[^"']*["'][^>]*>([\s\S]*?)<\/[^>]+>/i.exec(row)?.[1] ?? '';
      const title = gustoHtmlText(titleHtml);
      if (title) links.set(id, { id, title, url: url.toString() });
    } catch {
      continue;
    }
  }
  return [...links.values()];
}

async function fetchConcludisBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(board)) throw new Error('concludis: invalid tenant slug');
  const host = board.toLowerCase() + '.concludis.de';
  const target = new URL(source.targetUrl);
  const expectedPath = '/prj/lst/a181a603769c1f98ad927e7367c7aa51/GesamtlisteOffenePositionen.htm';
  if (target.protocol !== 'https:' || target.hostname.toLowerCase() !== host || target.pathname !== expectedPath) {
    throw new Error('concludis: unexpected listing URL');
  }
  const links = new Map<string, ConcludisLink>();
  let total: number | undefined;
  let partial = false;
  let complete = false;
  const maxPages = 200;
  for (let page = 1; page <= maxPages; page += 1) {
    const url = new URL(target);
    url.searchParams.set('page', String(page));
    let html: string;
    try {
      html = await fetchAtsHtmlPage(url.toString(), deps);
    } catch (error: unknown) {
      if (page === 1) throw error;
      partial = true;
      break;
    }
    const declared = concludisCount(html);
    if (declared === undefined) {
      if (page === 1) throw new Error('concludis: page count missing');
      partial = true;
      break;
    }
    if (total === undefined) total = declared;
    else if (total !== declared) {
      partial = true;
      break;
    }
    const before = links.size;
    for (const link of concludisLinks(html, new URL('https://' + host + '/'))) {
      if (!links.has(link.id)) links.set(link.id, link);
    }
    if (links.size >= declared) {
      complete = links.size === declared;
      if (!complete) partial = true;
      break;
    }
    if (links.size === before) {
      partial = true;
      break;
    }
    if (page === maxPages) partial = true;
  }
  if (!complete) partial = true;

  const items = [...links.values()].slice(0, 5_000);
  if (links.size > items.length) partial = true;
  const records: unknown[] = new Array(items.length);
  let detailFailed = false;
  let cursor = 0;
  const detailWorker = async () => {
    while (cursor < items.length) {
      const index = cursor++;
      const link = items[index]!;
      try {
        const html = await fetchAtsHtmlPage(link.url, deps);
        const posting = readJsonLdPostings(html)[0];
        if (!posting || !posting.title) {
          detailFailed = true;
          continue;
        }
        records[index] = {
          externalId: link.id,
          title: posting.title || link.title,
          company: posting.company || source.name,
          location: posting.location || undefined,
          remote: posting.remote === true || /remote/i.test(posting.location || ''),
          description: posting.description || link.title,
          employmentType: undefined,
          url: link.url,
          datePosted: posting.datePosted || undefined,
        };
        if (!posting.description) detailFailed = true;
      } catch {
        detailFailed = true;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, items.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, records.filter(Boolean), {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
  return partial || detailFailed ? { vacancies, partial: true } : vacancies;
}

async function fetchClinchBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(board)) throw new Error('clinch: invalid careers host');
  const target = new URL(source.targetUrl);
  if (target.protocol !== 'https:' || target.hostname.toLowerCase() !== board.toLowerCase() || target.pathname !== '/sitemap.xml') {
    throw new Error('clinch: unexpected sitemap URL');
  }
  const sitemap = await withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) => {
    const response = await fetch(target.toString(), {
      headers: { ...FETCH_HEADERS, Accept: 'application/xml, text/xml' },
      signal,
    });
    if (!response.ok) throw unreachableError(response);
    return response.text();
  });
  if (!/<urlset(?:\s[^>]*)?>/i.test(sitemap)) throw new Error('clinch: sitemap URL set missing');

  const links = new Map<string, { id: string; slug: string; url: string; title: string }>();
  for (const match of sitemap.matchAll(/<loc(?:\s[^>]*)?>([\s\S]*?)<\/loc\s*>/gi)) {
    const raw = (match[1] ?? '').replace(/&amp;/gi, '&').trim();
    try {
      const url = new URL(raw);
      if (url.protocol !== 'https:' || url.hostname.toLowerCase() !== board.toLowerCase()) continue;
      const slug = /^\/jobs\/([^/]+)\/?$/i.exec(url.pathname)?.[1];
      if (!slug) continue;
      const uuid = /-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(slug)?.[1];
      const id = uuid || slug;
      if (links.has(id)) continue;
      const titleSlug = slug.replace(/-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, '');
      links.set(id, { id, slug, url: url.toString(), title: titleSlug.replace(/-/g, ' ') });
    } catch {
      continue;
    }
  }

  const items = [...links.values()].slice(0, 5_000);
  let partial = links.size > items.length;
  let challengeSeen = false;
  let newDetails = 0;
  let cursor = 0;
  const records: unknown[] = new Array(items.length);
  const detailWorker = async () => {
    while (cursor < items.length) {
      const index = cursor++;
      const item = items[index]!;
      const known = deps.getKnownVacancy?.(item.id);
      if (known) {
        records[index] = {
          externalId: item.id,
          title: known.title || item.title,
          company: known.company || source.name,
          location: known.location || undefined,
          remote: known.isRemote === true,
          description: known.description,
          url: item.url,
          datePosted: known.publishedAt,
        };
        continue;
      }
      if (challengeSeen || newDetails >= 50) {
        partial = true;
        records[index] = {
          externalId: item.id,
          title: item.title,
          company: source.name,
          description: item.title,
          url: item.url,
        };
        continue;
      }
      newDetails += 1;
      await paceClinchRequest(deps);
      try {
        const response = await withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) => {
          return fetch(item.url, { headers: { ...FETCH_HEADERS, Accept: 'text/html,application/xhtml+xml' }, signal });
        });
        const html = await readAtsBody(response);
        if (isCloudflareChallenge(response.status, html)) {
          challengeSeen = true;
          partial = true;
          records[index] = {
            externalId: item.id,
            title: item.title,
            company: source.name,
            description: item.title,
            url: item.url,
          };
          continue;
        }
        if (!response.ok) {
          partial = true;
          continue;
        }
        const posting = readJsonLdPostings(html)[0];
        const description = posting?.description || gustoHtmlText(
          /<div\b[^>]*class=["'][^"']*\bjob-description\b[^"']*["'][^>]*>([\s\S]*?)<\/div\s*>/i.exec(html)?.[1] ?? '',
        );
        const title = posting?.title || item.title;
        if (!description) partial = true;
        records[index] = {
          externalId: item.id,
          title,
          company: source.name,
          location: posting?.location || undefined,
          remote: posting?.remote === true || /remote/i.test(posting?.location || ''),
          description: description || title,
          url: item.url,
          datePosted: posting?.datePosted,
        };
      } catch {
        partial = true;
      }
    }
  };
  await detailWorker();
  const vacancies = normalizeJsonSource(source.id, records.filter(Boolean), {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
  return partial || challengeSeen ? { vacancies, partial: true } : vacancies;
}

interface OpenCatsLink {
  readonly id: string;
  readonly title: string;
  readonly url: string;
}

function openCatsLinks(html: string, base: URL): OpenCatsLink[] {
  const links = new Map<string, OpenCatsLink>();
  for (const match of html.matchAll(/<a\b[^>]*>/gi)) {
    const tag = match[0];
    const href = /\bhref\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]?.replace(/&amp;/gi, '&') ?? '';
    if (!href) continue;
    try {
      const url = new URL(href, base);
      if (url.protocol !== 'https:' || url.hostname.toLowerCase() !== base.hostname.toLowerCase() ||
          url.searchParams.get('p') !== 'showJob') continue;
      const id = url.searchParams.get('ID') || '';
      if (!/^\d+$/.test(id) || links.has(id)) continue;
      const start = (match.index ?? 0) + tag.length;
      const end = html.indexOf('</a', start);
      const title = end >= 0 ? gustoHtmlText(html.slice(start, end)) : '';
      if (title && !/general application|open application|apply here/i.test(title)) {
        links.set(id, { id, title, url: url.toString() });
      }
    } catch {
      continue;
    }
  }
  return [...links.values()];
}

function openCatsDescription(html: string): string {
  const names = ['descriptive', 'job-description', 'job-decription', 'description'];
  for (const name of names) {
    const byId = new RegExp(
      '<([a-z][a-z0-9]*)\\b(?=[^>]*\\bid=["\\\']' + name + '["\\\'])[^>]*>',
      'i',
    ).exec(html);
    const byClass = new RegExp(
      '<([a-z][a-z0-9]*)\\b(?=[^>]*\\bclass=["\\\'][^"\\\']*\\b' + name + '\\b[^"\\\']*["\\\'])[^>]*>',
      'i',
    ).exec(html);
    const opening = byId ?? byClass;
    if (opening) {
      const content = elementInnerHtml(html, opening[1]!, opening)?.content ?? '';
      const description = gustoHtmlText(content);
      if (description) return description;
    }
  }
  return '';
}

function openCatsLocation(html: string): string {
  const table = /<table\b(?=[^>]*\bid=["']detailsTable["'])[^>]*>([\s\S]*?)<\/table\s*>/i.exec(html)?.[1] ?? '';
  for (const row of table.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr\s*>/gi)) {
    const cells = [...(row[1] ?? '').matchAll(/<(?:td|th)\b[^>]*>([\s\S]*?)<\/(?:td|th)\s*>/gi)]
      .map((cell) => gustoHtmlText(cell[1] ?? ''));
    if (cells.length >= 2 && /location|workplace/i.test(cells[0] ?? '')) return cells[1] ?? '';
  }
  return '';
}

async function fetchCatchTalentsBoard(
  source: VacancySourceConfig,
  board: string,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[1-9][0-9]{0,17}$/.test(board)) throw new Error('catchtalents: invalid company id');
  const target = new URL(source.targetUrl);
  const expectedPath = '/jobboard/companies/' + board + '/jobs';
  if (target.protocol !== 'https:' || target.hostname.toLowerCase() !== 'api.catch-talents.de' || target.pathname !== expectedPath) {
    throw new Error('catchtalents: unexpected listing endpoint');
  }

  const pageSize = 25;
  const maxPages = 500;
  const listings = new Map<string, Record<string, unknown>>();
  let total: number | undefined;
  let partial = false;
  let complete = false;
  for (let page = 0; page < maxPages; page += 1) {
    const url = new URL(target);
    url.searchParams.set('offset', String(page * pageSize));
    url.searchParams.set('limit', String(pageSize));
    let response: Record<string, unknown>;
    try {
      response = await withRequestTimeout(JSON_SOURCE_TIMEOUT_MS, async (signal) => {
        const res = await fetch(url.toString(), {
          headers: { ...FETCH_HEADERS, Accept: 'application/json' },
          signal,
        });
        if (!res.ok) throw unreachableError(res);
        return objectRecord(JSON.parse(await readAtsBody(res)) as unknown);
      });
    } catch (error: unknown) {
      if (page === 0) throw error;
      partial = true;
      break;
    }
    const declared = Number(response.total);
    if (!Array.isArray(response.results) || !Number.isFinite(declared) || declared < 0) {
      if (page === 0) throw new Error('catchtalents: listing response missing total or results');
      partial = true;
      break;
    }
    if (total === undefined) total = declared;
    else if (total !== declared) {
      partial = true;
      break;
    }
    const rows = response.results.map(objectRecord);
    let added = 0;
    for (const row of rows) {
      const rawId = row.id;
      const id = typeof rawId === 'number' ? String(rawId) : gemText(rawId);
      if (!id || listings.has(id)) {
        partial = true;
        continue;
      }
      listings.set(id, row);
      added += 1;
    }
    if (listings.size >= declared) {
      complete = listings.size === declared;
      if (!complete) partial = true;
      break;
    }
    if (rows.length === 0 || added === 0) {
      partial = true;
      break;
    }
    if (page === maxPages - 1) partial = true;
  }
  if (!complete) partial = true;

  const items = [...listings.entries()];
  const records: unknown[] = new Array(items.length);
  let detailFailed = false;
  let cursor = 0;
  const detailWorker = async () => {
    while (cursor < items.length) {
      const index = cursor++;
      const [id, listing] = items[index]!;
      const listTitle = gemText(listing.jobTitle);
      const companyId = gemText(listing.companyID) || board;
      let detail: Record<string, unknown> = {};
      try {
        detail = await withRequestTimeout(JSON_SOURCE_TIMEOUT_MS, async (signal) => {
          const res = await fetch('https://api.catch-talents.de/jobboard/jobs/' + encodeURIComponent(id), {
            headers: { ...FETCH_HEADERS, Accept: 'application/json' },
            signal,
          });
          if (!res.ok) throw unreachableError(res);
          return objectRecord(JSON.parse(await readAtsBody(res)) as unknown);
        });
      } catch {
        detailFailed = true;
      }
      if (detail.open === false) continue;
      if (typeof detail.open !== 'boolean') detailFailed = true;
      const title = gemText(detail.jobTitle) || listTitle;
      const locations = Array.isArray(detail.workLocations)
        ? detail.workLocations.map(objectRecord)
        : [];
      const cityValues = locations.map((loc) => gemText(loc.city)).filter(Boolean);
      const location = [...new Set(cityValues)].join('; ');
      const workingModel = gemText(detail.workingModel).toLowerCase();
      records[index] = {
        externalId: id,
        title,
        company: gemText(detail.companyTitle) || source.name,
        location: location || undefined,
        remote: workingModel === 'remote' || workingModel === 'fully_remote' || /remote/i.test(location),
        description: gustoHtmlText(gemText(detail.description)) || title,
        url: 'https://jobboard.catch-talents.de/companies/' + encodeURIComponent(companyId) +
          '/jobs/' + encodeURIComponent(id),
        datePosted: gemText(detail.postingTime) || undefined,
      };
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, items.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, records.filter(Boolean), {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
  return partial || detailFailed ? { vacancies, partial: true } : vacancies;
}

async function fetchOpenCatsBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  const normalized = board.replace(/\/+$/, '');
  if (!/^[a-z0-9.-]+\.[a-z]{2,}(?:\/[a-z0-9._-]+)*$/i.test(normalized)) {
    throw new Error('opencats: board must be a portal host with optional mount path');
  }
  const target = new URL(source.targetUrl);
  const expectedPath = '/' + (normalized.split('/').slice(1).join('/') ? normalized.split('/').slice(1).join('/') + '/' : '') +
    'index.php';
  if (target.protocol !== 'https:' || target.hostname.toLowerCase() !== normalized.split('/')[0] || target.pathname !== expectedPath) {
    throw new Error('opencats: unexpected listing URL');
  }
  const base = new URL('https://' + normalized.split('/')[0] + '/' + normalized.split('/').slice(1).join('/') + '/');
  const html = await fetchAtsHtmlPage(target.toString(), deps);
  const links = openCatsLinks(html, base);
  const records: unknown[] = new Array(links.length);
  let detailFailed = false;
  let cursor = 0;
  const detailWorker = async () => {
    while (cursor < links.length) {
      const index = cursor++;
      const link = links[index]!;
      try {
        const detail = await fetchAtsHtmlPage(link.url, deps);
        const description = openCatsDescription(detail);
        const location = openCatsLocation(detail);
        if (!description) detailFailed = true;
        records[index] = {
          externalId: link.id,
          title: link.title,
          company: source.name,
          location: location || undefined,
          remote: /remote/i.test(location),
          description: description || link.title,
          url: link.url,
        };
      } catch {
        detailFailed = true;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, links.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, records.filter(Boolean), {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
  return detailFailed ? { vacancies, partial: true } : vacancies;
}

async function fetchEployBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(board)) throw new Error('eploy: invalid careers host');
  const target = new URL(source.targetUrl);
  if (target.protocol !== 'https:' || target.hostname.toLowerCase() !== board.toLowerCase() || target.pathname !== '/live-jobs.xml') {
    throw new Error('eploy: unexpected live-jobs sitemap URL');
  }
  const sitemap = await withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) => {
    const response = await fetch(target.toString(), {
      headers: { ...FETCH_HEADERS, Accept: 'application/xml, text/xml' },
      signal,
    });
    if (!response.ok) throw unreachableError(response);
    return response.text();
  });
  if (!/<urlset(?:\s[^>]*)?>/i.test(sitemap) || /<sitemapindex(?:\s|>)/i.test(sitemap)) {
    throw new Error('eploy: live-jobs.xml is not a URL set');
  }

  const links = new Map<string, { id: string; url: string }>();
  for (const match of sitemap.matchAll(/<loc(?:\s[^>]*)?>([\s\S]*?)<\/loc\s*>/gi)) {
    const raw = (match[1] ?? '').replace(/&amp;/gi, '&').trim();
    try {
      const url = new URL(raw);
      const host = url.hostname.toLowerCase();
      if (
        url.protocol !== 'https:' ||
        (host !== board.toLowerCase() && !host.endsWith('.eploy.net'))
      ) continue;
      const id = /^\/vacancies\/(\d+)\/[^/]+\.html$/i.exec(url.pathname)?.[1];
      if (id && !links.has(id)) links.set(id, { id, url: url.toString() });
    } catch {
      continue;
    }
  }

  const allLinks = [...links.values()];
  const items = allLinks.slice(0, 5_000);
  const partial = allLinks.length > items.length;
  let detailFailed = false;
  const records: unknown[] = new Array(items.length);
  let cursor = 0;
  const detailWorker = async () => {
    while (cursor < items.length) {
      const index = cursor++;
      const link = items[index]!;
      try {
        const html = await fetchAtsHtmlPage(link.url, deps);
        const posting = readJsonLdPostings(html)[0] ?? eployFallbackPosting(html);
        if (!posting?.title || !posting.description) {
          detailFailed = true;
          continue;
        }
        records[index] = {
          externalId: link.id,
          title: posting.title,
          company: source.name,
          location: posting.location || undefined,
          remote: posting.remote === true || /remote/i.test(posting.location || ''),
          description: posting.description,
          url: link.url,
          datePosted: posting.datePosted || undefined,
        };
      } catch {
        detailFailed = true;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, items.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, records.filter(Boolean), {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
  return partial || detailFailed ? { vacancies, partial: true } : vacancies;
}

async function fetchBeesiteBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(board)) throw new Error('beesite: invalid careers host');
  const target = new URL(source.targetUrl);
  if (target.protocol !== 'https:' || target.hostname.toLowerCase() !== board.toLowerCase() || target.pathname !== '/search') {
    throw new Error('beesite: unexpected search endpoint');
  }

  const pageSize = 100;
  const maxPages = 300;
  const seen = new Set<string>();
  const records: unknown[] = [];
  let total: number | undefined;
  let partial = false;
  let complete = false;
  for (let page = 0; page < maxPages; page += 1) {
    const data = JSON.stringify({
      LanguageCode: 'EN',
      SearchParameters: { FirstItem: page * pageSize + 1, CountItem: pageSize },
    });
    const url = new URL(target);
    url.searchParams.set('data', data);
    let response: Record<string, unknown>;
    try {
      response = await withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) => {
        const res = await fetch(url.toString(), {
          headers: { ...FETCH_HEADERS, Accept: 'application/json' },
          signal,
        });
        if (!res.ok) throw unreachableError(res);
        return objectRecord(JSON.parse(await readAtsBody(res)) as unknown);
      });
    } catch (error: unknown) {
      if (page === 0) throw error;
      partial = true;
      break;
    }
    const result = objectRecord(response.SearchResult);
    const declared = Number(result.SearchResultCountAll);
    if (!Array.isArray(result.SearchResultItems) || !Number.isFinite(declared) || declared < 0) {
      if (page === 0) throw new Error('beesite: SearchResult envelope missing');
      partial = true;
      break;
    }
    if (total === undefined) total = declared;
    else if (total !== declared) {
      partial = true;
      break;
    }
    const items = result.SearchResultItems.map(objectRecord);
    let added = 0;
    for (const raw of items) {
      const id = gemText(raw.MatchedObjectId);
      const descriptor = objectRecord(raw.MatchedObjectDescriptor);
      if (!id || seen.has(id)) {
        partial = true;
        continue;
      }
      seen.add(id);
      added += 1;
      const title = gustoHtmlText(gemText(descriptor.PositionTitle));
      const rawUrl = gemText(descriptor.PositionURI);
      let urlValue = '';
      try {
        const candidate = new URL(rawUrl);
        if (candidate.protocol === 'https:' || candidate.protocol === 'http:') urlValue = candidate.toString();
      } catch {
        urlValue = '';
      }
      if (!title || !urlValue) {
        partial = true;
        continue;
      }
      const descriptions = Array.isArray(descriptor.PositionFormattedDescription)
        ? descriptor.PositionFormattedDescription.map(objectRecord)
        : [];
      let description = descriptions.map((part) => [
        gemText(part.Content),
        gemText(part.Tasks),
        gemText(part.Qualifications),
      ].filter(Boolean).join('\n')).filter(Boolean).join('\n');
      const locations = Array.isArray(descriptor.PositionLocation)
        ? descriptor.PositionLocation.map(objectRecord)
        : [];
      const location = [...new Set(locations.map((place) =>
        [gemText(place.CityName), gemText(place.CountryName)].filter(Boolean).join(', ')
      ).filter(Boolean))].join('; ');
      const schedules = Array.isArray(descriptor.PositionSchedule)
        ? descriptor.PositionSchedule.map((value) => gemText(objectRecord(value).Name))
        : [];
      const careerLevels = Array.isArray(descriptor.CareerLevel)
        ? descriptor.CareerLevel.map((value) => gemText(objectRecord(value).Name))
        : [];
      let employmentType: string | undefined;
      if (careerLevels.some((level) => /^internship$/i.test(level))) employmentType = 'internship';
      else if (/^full/i.test(schedules[0] ?? '')) employmentType = 'full_time';
      else if (/^part/i.test(schedules[0] ?? '')) employmentType = 'part_time';
      if (!description && urlValue.startsWith('https://')) {
        try {
          const html = await fetchAtsHtmlPage(urlValue, deps);
          description = readJsonLdPostings(html)[0]?.description ||
            gustoHtmlText(/<div\b[^>]*class=["'][^"']*\bjobad-dynamic-html-container\b[^"']*["'][^>]*>([\s\S]*?)<\/div\s*>/i.exec(html)?.[1] ?? '');
        } catch {
          partial = true;
        }
      }
      if (!description) {
        partial = true;
        description = title;
      }
      records.push({
        externalId: id,
        title,
        company: source.name,
        location: location || undefined,
        remote: /remote/i.test(location),
        description,
        employmentType,
        url: urlValue,
        datePosted: gemText(descriptor.PublicationStartDate) || undefined,
      });
    }
    if (items.length < pageSize || seen.size >= declared) {
      complete = seen.size === declared;
      if (!complete) partial = true;
      break;
    }
    if (added === 0) {
      partial = true;
      break;
    }
    if (page === maxPages - 1) partial = true;
  }
  if (!complete) partial = true;
  const vacancies = normalizeJsonSource(source.id, records, {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: target.toString(),
  });
  return partial ? { vacancies, partial: true } : vacancies;
}

let onlyfyRequestQueue: Promise<void> = Promise.resolve();
let onlyfyNextRequestAt = 0;

async function paceOnlyfyRequest(deps: MultiSourceFetcherDeps): Promise<void> {
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? defaultSleep;
  const queued = onlyfyRequestQueue.then(async () => {
    const delay = Math.max(0, onlyfyNextRequestAt - now());
    if (delay > 0) await sleep(delay);
    onlyfyNextRequestAt = now() + 333;
  });
  onlyfyRequestQueue = queued.then(() => undefined, () => undefined);
  await queued;
}

async function fetchAtsHtmlBoard(
  source: VacancySourceConfig,
  provider: string,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  const validBoard = provider === 'hiringthing'
    ? /^[a-z0-9][a-z0-9.-]*$/i.test(board)
    : provider === 'luxoft'
      ? /^[a-z0-9.-]+\.luxoft\.com$/i.test(board)
      : /^[a-z0-9][a-z0-9-]*$/i.test(board);
  if (!validBoard) {
    throw new Error(`${provider}: invalid board slug`);
  }
  const base = new URL(source.targetUrl);
  if (provider === 'luxoft' && (base.protocol !== 'https:' || base.hostname.toLowerCase() !== board.toLowerCase() || base.pathname !== '/jobs' || base.searchParams.get('perPage') !== '60')) {
    throw new Error('luxoft: unexpected listing URL');
  }
  const links = new Map<string, AtsHtmlBoardLink>();
  let partial = false;
  let listingHtml = '';
  const maxPages = provider === 'careerplug' || provider === 'gohire' || provider === 'freshteam' || provider === 'careerspage' || provider === 'onlyfy' || provider === 'luxoft' ? 100 : provider === 'hrmos' ? 50 : 1;

  for (let page = 1; page <= maxPages; page += 1) {
    const pageUrl = new URL(source.targetUrl);
    if ((provider === 'careerplug' || provider === 'hrmos' || provider === 'gohire' || provider === 'freshteam' || provider === 'careerspage' || provider === 'onlyfy' || provider === 'luxoft') && page > 1) pageUrl.searchParams.set('page', String(page));
    let html: string;
    try {
      if (provider === 'gohire') await paceWorkstreamRequest(deps);
      if (provider === 'onlyfy') await paceOnlyfyRequest(deps);
      html = await fetchAtsHtmlPage(pageUrl.toString(), deps);
      listingHtml = html;
    } catch (error: unknown) {
      if (page === 1 || provider === 'gohire') throw error;
      partial = true;
      break;
    }
    const before = links.size;
    const pageLinks = htmlBoardLinks(html, base, provider);
    for (const link of pageLinks) {
      if (!links.has(link.id)) links.set(link.id, link);
    }
    if (provider === 'hrmos') {
      if (pageLinks.length === 0) break;
      if (page === maxPages) partial = true;
      continue;
    }
    if (provider === 'gohire') {
      if (pageLinks.length === 0 || links.size === before) break;
      if (page === maxPages) partial = true;
      continue;
    }
    if (provider === 'freshteam' || provider === 'careerspage' || provider === 'onlyfy' || provider === 'luxoft') {
      if (pageLinks.length === 0 || links.size === before) break;
      if (page === maxPages) partial = true;
      continue;
    }
    if (provider !== 'careerplug' || links.size === before) break;
    if (page === maxPages) partial = true;
  }

  if (provider === 'hiringthing' && !hiringThingListingComplete(listingHtml, new Set(links.keys()))) partial = true;

  if (provider === 'betterteam' && links.size >= 300) {
    throw new Error('betterteam: listing reached the 300-job ceiling without proof of completeness');
  }

  const items = [...links.values()];
  const records: unknown[] = new Array(items.length);
  let detailFailed = false;
  let stopGohireDetails = false;
  let viterbitNewDetails = 0;
  let cursor = 0;
  const detailWorker = async () => {
    while (cursor < items.length && !stopGohireDetails) {
      const index = cursor++;
      const link = items[index]!;
      if (provider === 'viterbit') {
        const known = deps.getKnownVacancy?.(link.id);
        if (known) {
          records[index] = {
            externalId: link.id,
            title: known.title,
            company: known.company || source.name,
            location: known.location || undefined,
            remote: known.isRemote === true,
            description: known.description,
            url: link.url,
            datePosted: known.publishedAt,
          };
          continue;
        }
        if (viterbitNewDetails >= 300) {
          partial = true;
          continue;
        }
        viterbitNewDetails += 1;
      }
      try {
        if (provider === 'gohire') await paceWorkstreamRequest(deps);
        if (provider === 'onlyfy') await paceOnlyfyRequest(deps);
        const html = await fetchAtsHtmlPage(link.url, deps);
        const posting = readJsonLdPostings(html)[0] ??
          (provider === 'odoo' ? readOdooMicrodata(html) : provider === 'catsone' ? readCatsoneDetail(html) : undefined);
        if (!posting || !posting.title) {
          detailFailed = true;
          continue;
        }
        records[index] = {
          externalId: link.id,
          url: link.url,
          title: posting.title,
          company: posting.company,
          description: posting.description,
          location: posting.location,
          remote: posting.remote,
          datePosted: posting.datePosted,
        };
      } catch (error: unknown) {
        detailFailed = true;
        if (provider === 'gohire' && error instanceof Error && /\b429\b/.test(error.message)) stopGohireDetails = true;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(2, items.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, records.filter(Boolean), {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: source.targetUrl,
  });
  return partial || detailFailed ? { vacancies, partial: true } : vacancies;
}

function parseUkgReadyBoard(board: string): { host: string; tenant: string } {
  const [host, tenant, ...extra] = board.split('/');
  const supportedHost =
    host?.endsWith('.saashr.com') ||
    host?.endsWith('.entertimeonline.com') ||
    host?.endsWith('.yourpayrollhr.com') ||
    host?.endsWith('.mykronos.com') ||
    (host ? /^secure\.workforceready\.[a-z.]+$/i.test(host) : false);
  if (!host || !tenant || extra.length > 0 || !supportedHost || !/^[a-z0-9._-]+$/i.test(tenant)) {
    throw new Error('ukgready: board must be an approved host and tenant separated by /');
  }
  return { host, tenant };
}

function extractUkgDetail(html: string): Record<string, unknown> | undefined {
  const marker = 'CandidateOpportunityDetail(';
  const markerStart = html.indexOf(marker);
  if (markerStart < 0) return undefined;
  const start = html.indexOf('{', markerStart + marker.length);
  if (start < 0) return undefined;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < html.length; index += 1) {
    const char = html[index]!;
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === '{') depth += 1;
    else if (char === '}' && --depth === 0) {
      try {
        return objectRecord(JSON.parse(html.slice(start, index + 1)));
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

async function fetchAdpMyJobs(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9._-]+$/i.test(board)) throw new Error('adpmyjobs: invalid career-site slug');
  const siteUrl = 'https://myjobs.adp.com/public/staffing/v1/career-site/' + encodeURIComponent(board);
  const siteResult = await fetchJsonPayload({ url: siteUrl }, deps.fetchWithStealth);
  const orgoid = gupyText(objectRecord(siteResult.payload).orgoid);
  if (!orgoid) throw new Error('adpmyjobs: career site returned no orgoid');

  const listingUrl = 'https://my.adp.com/myadp_prefix/mycareer/public/staffing/v1/job-requisitions';
  const pageSize = 50;
  const postings: unknown[] = [];
  let total = Number.POSITIVE_INFINITY;
  let observedAt = siteResult.observedAt;
  let reachedEnd = false;
  let partial = false;
  for (let page = 0; page < 100; page += 1) {
    const skip = page * pageSize;
    try {
      const result = await fetchJsonPayload({
        url: listingUrl + '?%24top=' + pageSize + '&%24skip=' + skip,
        headers: { orgoid },
      }, deps.fetchWithStealth);
      observedAt = result.observedAt;
      const response = objectRecord(result.payload);
      const rows = Array.isArray(response.jobRequisitions) ? response.jobRequisitions : [];
      const reportedTotal = Number(response.count);
      if (Number.isFinite(reportedTotal)) total = reportedTotal;
      if (rows.length === 0) {
        reachedEnd = true;
        break;
      }
      postings.push(...rows);
      if (postings.length >= total) {
        reachedEnd = true;
        break;
      }
    } catch (error: unknown) {
      if (page === 0) throw error;
      partial = true;
      break;
    }
  }
  if (!reachedEnd && postings.length < total) partial = true;

  const records: unknown[] = new Array(postings.length);
  let cursor = 0;
  let detailFailed = false;
  const detailWorker = async () => {
    while (cursor < postings.length) {
      const index = cursor++;
      const posting = objectRecord(postings[index]);
      const id = gupyText(posting.reqId);
      const title = gupyText(posting.jobTitle);
      const url = 'https://myjobs.adp.com/' + encodeURIComponent(board) + '/cx/job/' + encodeURIComponent(id);
      const known = id ? deps.getKnownVacancy?.(source.id + ':' + id) : undefined;
      const knownDescription =
        known?.fullDescription ||
        (known?.description && known.description !== known.title ? known.description : '');
      if (!id || !title) {
        detailFailed = true;
        continue;
      }
      if (known && knownDescription) {
        records[index] = {
          ...posting,
          url,
          jobDescription: known.description,
          postingDate: known.publishedAt,
          jobTitle: known.title || title,
        };
        continue;
      }
      try {
        const detailResult = await fetchJsonPayload({
          url: listingUrl + '/' + encodeURIComponent(id),
          headers: { orgoid },
        }, deps.fetchWithStealth);
        const detailRows = objectRecord(detailResult.payload).jobRequisitions;
        const detail = Array.isArray(detailRows) ? objectRecord(detailRows[0]) : {};
        const description = gupyText(detail.jobDescription) || gupyText(posting.jobDescription);
        if (!description) detailFailed = true;
        records[index] = {
          ...posting,
          ...detail,
          reqId: id,
          jobTitle: gupyText(detail.jobTitle) || title,
          jobDescription: description || title,
          url,
        };
      } catch {
        detailFailed = true;
        records[index] = { ...posting, reqId: id, url, jobDescription: gupyText(posting.jobDescription) || title };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(2, postings.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, records.filter(Boolean), {
    observedAt,
    sourceName: source.name,
    sourceUrl: listingUrl,
  });
  return partial || detailFailed ? { vacancies, partial: true } : vacancies;
}

async function fetchAdpBoard(
  source: VacancySourceConfig,
  board: string,
  getKnownVacancy: (id: string) => UnifiedVacancy | undefined,
): Promise<UnifiedVacancy[] | SourceReading> {
  const [cid, ccId, ...extra] = board.split(':');
  if (!cid || !ccId || extra.length > 0) throw new Error('adp: board must be cid:ccId');
  const baseUrl = 'https://workforcenow.adp.com/mascsr/default/careercenter/public/events/staffing/v1/job-requisitions';
  const pageSize = 50;
  const maxPages = 100;
  const postings: unknown[] = [];
  let skip = 0;
  let total = Number.POSITIVE_INFINITY;
  let observedAt = new Date().toISOString();
  let partial = false;

  for (let page = 0; page < maxPages && skip < total; page += 1) {
    const params = new URLSearchParams({
      cid,
      ccId,
      lang: 'en_US',
      locale: 'en_US',
      '$top': String(pageSize),
      '$skip': String(skip),
    });
    try {
      const result = await fetchJsonPayload({ url: `${baseUrl}?${params.toString()}` });
      observedAt = result.observedAt;
      const response = objectRecord(result.payload);
      const rows = Array.isArray(response.jobRequisitions) ? response.jobRequisitions as unknown[] : [];
      const meta = objectRecord(response.meta);
      total = Number(meta.totalNumber) || rows.length;
      postings.push(...rows);
      if (rows.length === 0) break;
      skip += rows.length;
    } catch (error: unknown) {
      if (page === 0) throw error;
      partial = true;
      break;
    }
  }
  if (skip < total && postings.length >= maxPages * pageSize) partial = true;

  const enriched: unknown[] = new Array(postings.length);
  let cursor = 0;
  let detailFailed = false;
  const detailWorker = async () => {
    while (cursor < postings.length) {
      const index = cursor++;
      const posting = objectRecord(postings[index]);
      const id = gupyText(posting.itemID);
      const known = id ? getKnownVacancy(`${source.id}:${id}`) : undefined;
      const knownDescription =
        known?.fullDescription ||
        (known?.description && known.description !== known.title ? known.description : '');
      const [boardCid, boardCcId] = board.split(':');
      const jobUrl =
        `https://workforcenow.adp.com/mascsr/default/mdf/recruitment/recruitment.html?cid=${encodeURIComponent(boardCid ?? '')}&ccId=${encodeURIComponent(boardCcId ?? '')}&jobId=${encodeURIComponent(id)}&lang=en_US`;
      if (known && knownDescription) {
        enriched[index] = {
          ...posting,
          url: jobUrl,
          fullDescription: known.fullDescription ?? known.description,
          requisitionDescription: known.description,
          publishedAt: known.publishedAt,
        };
        continue;
      }
      if (!id) {
        detailFailed = true;
        enriched[index] = { ...posting, url: jobUrl };
        continue;
      }
      try {
        const params = new URLSearchParams({ cid, ccId, lang: 'en_US', locale: 'en_US' });
        const detailUrl = `${baseUrl}/${encodeURIComponent(id)}?${params.toString()}`;
        const result = await fetchJsonPayload({ url: detailUrl });
        const detail = objectRecord(result.payload);
        enriched[index] = {
          ...posting,
          ...detail,
          url: jobUrl,
          fullDescription: gupyText(detail.requisitionDescription) || undefined,
          publishedAt: gupyText(detail.postDate) || gupyText(posting.postDate) || undefined,
        };
      } catch {
        detailFailed = true;
        enriched[index] = {
          ...posting,
          url: jobUrl,
          requisitionDescription: gupyText(posting.requisitionDescription),
          publishedAt: known?.publishedAt,
        };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(2, postings.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, enriched, {
    observedAt,
    sourceName: source.name,
    sourceUrl: source.targetUrl,
  });
  return partial || detailFailed ? { vacancies, partial: true } : vacancies;
}

async function fetchUkgBoard(
  source: VacancySourceConfig,
  board: string,
  getKnownVacancy: (id: string) => UnifiedVacancy | undefined,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  const [host, tenant, guid, ...extra] = board.split('/');
  const supportedHost =
    host?.endsWith('.ultipro.com') ||
    host?.endsWith('.ultipro.ca') ||
    host?.endsWith('.ultipro.net');
  if (
    !host ||
    !tenant ||
    !guid ||
    extra.length > 0 ||
    !supportedHost ||
    !/^[a-z0-9-]+$/i.test(tenant) ||
    !/^[a-z0-9-]+$/i.test(guid)
  ) {
    throw new Error('ukg: board must be <recruiting host>/<tenant>/<board guid>');
  }

  const listUrl = `https://${host}/${tenant}/JobBoard/${guid}/JobBoardView/LoadSearchResults`;
  const pageSize = 50;
  const postings: unknown[] = [];
  let skip = 0;
  let total = Number.POSITIVE_INFINITY;
  let observedAt = new Date().toISOString();
  let partial = false;
  for (let page = 0; postings.length < total; page += 1) {
    try {
      const result = await fetchJsonPayload({
        url: listUrl,
        method: 'POST',
        body: { opportunitySearch: { Top: pageSize, Skip: skip } },
      });
      observedAt = result.observedAt;
      const response = objectRecord(result.payload);
      const rows = Array.isArray(response.opportunities) ? response.opportunities as unknown[] : [];
      total = Number(response.totalCount) || rows.length;
      postings.push(...rows);
      if (rows.length === 0) break;
      skip += rows.length;
    } catch (error: unknown) {
      if (page === 0) throw error;
      partial = true;
      break;
    }
    if (page >= 999) {
      partial = true;
      break;
    }
  }

  const enriched: unknown[] = new Array(postings.length);
  let cursor = 0;
  let detailFailed = false;
  const detailWorker = async () => {
    while (cursor < postings.length) {
      const index = cursor++;
      const posting = objectRecord(postings[index]);
      const id = gupyText(posting.Id);
      const title = gupyText(posting.Title);
      const jobUrl = `https://${host}/${tenant}/JobBoard/${guid}/OpportunityDetail?opportunityId=${encodeURIComponent(id)}`;
      const known = id ? getKnownVacancy(`${source.id}:${id}`) : undefined;
      const knownDescription =
        known?.fullDescription ||
        (known?.description && known.description !== known.title ? known.description : '');
      if (known && knownDescription) {
        enriched[index] = {
          ...posting,
          id,
          url: jobUrl,
          job_description: known.description,
          fullDescription: known.fullDescription ?? known.description,
          employmentType: known.employmentType,
          isRemote: known.isRemote,
        };
        continue;
      }
      if (!id) {
        detailFailed = true;
        enriched[index] = { ...posting, id, url: jobUrl };
        continue;
      }
      try {
        const html = await fetchAtsHtmlPage(jobUrl, deps);
        const detail = extractUkgDetail(html);
        if (!detail || !gupyText(detail.Description)) {
          detailFailed = true;
          enriched[index] = {
            ...posting,
            id,
            url: jobUrl,
            job_description: gupyText(posting.BriefDescription) || title,
          };
          continue;
        }
        enriched[index] = {
          ...posting,
          id,
          url: jobUrl,
          job_description: gupyText(detail.Description),
          fullDescription: gupyText(detail.Description),
          employmentType:
            detail.FullTime === true ? 'full_time' : detail.FullTime === false ? 'part_time' : '',
        };
      } catch {
        detailFailed = true;
        enriched[index] = {
          ...posting,
          id,
          url: jobUrl,
          job_description: known?.description || gupyText(posting.BriefDescription) || title,
          fullDescription: known?.fullDescription,
          employmentType: known?.employmentType,
          isRemote: known?.isRemote,
        };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(2, postings.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, enriched, {
    observedAt,
    sourceName: source.name,
    sourceUrl: listUrl,
  });
  return partial || detailFailed ? { vacancies, partial: true } : vacancies;
}

async function fetchUkgReadyBoard(
  source: VacancySourceConfig,
  board: string,
  getKnownVacancy?: (id: string) => UnifiedVacancy | undefined,
): Promise<UnifiedVacancy[] | SourceReading> {
  let parsedBoard: { host: string; tenant: string } | undefined;
  try {
    const target = new URL(source.targetUrl);
    const tenant = /\/companies\/%7C([^/]+)\/job-requisitions/i.exec(target.pathname)?.[1];
    if (tenant) parsedBoard = { host: target.hostname, tenant: decodeURIComponent(tenant) };
  } catch {
    // Fall back to the full provider slug below.
  }
  const { host, tenant } = parsedBoard ?? parseUkgReadyBoard(board);
  const baseUrl = `https://${host}/ta/rest/ui/recruitment/companies/%7C${encodeURIComponent(tenant)}/job-requisitions`;
  const pageSize = 200;
  const maxPages = 200;
  const postings: unknown[] = [];
  let total = Number.POSITIVE_INFINITY;
  let observedAt = new Date().toISOString();
  let partial = false;

  for (let page = 1; page <= maxPages && postings.length < total; page += 1) {
    const url = `${baseUrl}?offset=${page}&size=${pageSize}`;
    try {
      const result = await fetchJsonPayload({ url });
      observedAt = result.observedAt;
      const response = objectRecord(result.payload);
      const rows = Array.isArray(response.job_requisitions) ? response.job_requisitions as unknown[] : [];
      const paging = objectRecord(response._paging);
      total = Number(paging.total) || rows.length;
      postings.push(...rows);
      if (rows.length === 0) break;
    } catch (error: unknown) {
      if (page === 1) throw error;
      partial = true;
      break;
    }
  }
  if (postings.length < total && postings.length >= maxPages * pageSize) partial = true;

  const enriched: unknown[] = new Array(postings.length);
  let cursor = 0;
  let detailFailed = false;
  const detailWorker = async () => {
    while (cursor < postings.length) {
      const index = cursor++;
      const posting = objectRecord(postings[index]);
      const id = gupyText(posting.id);
      const title = gupyText(posting.job_title);
      const jobUrl = `https://${host}/ta/${encodeURIComponent(tenant)}.careers?ShowJob=${encodeURIComponent(id)}`;
      const known = id ? getKnownVacancy?.(`${source.id}:${id}`) : undefined;
      const knownDescription =
        known?.fullDescription ||
        (known?.description && known.description !== known.title ? known.description : '');
      if (known && knownDescription) {
        enriched[index] = {
          ...posting,
          url: jobUrl,
          job_description: known.description,
          fullDescription: known.fullDescription ?? known.description,
          employee_type: { name: known.employmentType ?? '' },
          publishedAt: known.publishedAt,
        };
        continue;
      }
      if (!id) {
        detailFailed = true;
        enriched[index] = { ...posting, url: jobUrl };
        continue;
      }
      try {
        const detailUrl = `${baseUrl}/${encodeURIComponent(id)}`;
        const result = await fetchJsonPayload({ url: detailUrl });
        const detail = objectRecord(result.payload);
        const description = [
          gupyText(detail.job_description),
          gupyText(detail.job_requirement),
        ].filter(Boolean).join('\n\n');
        enriched[index] = {
          ...posting,
          url: jobUrl,
          job_description: description || gupyText(posting.job_description) || title,
          fullDescription: description || undefined,
          employee_type: detail.employee_type ?? posting.employee_type,
        };
      } catch {
        detailFailed = true;
        enriched[index] = {
          ...posting,
          url: jobUrl,
          job_description: known?.description || gupyText(posting.job_description) || title,
          fullDescription: known?.fullDescription,
          employee_type: posting.employee_type,
          publishedAt: known?.publishedAt,
        };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(2, postings.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, enriched, {
    observedAt,
    sourceName: source.name,
    sourceUrl: source.targetUrl,
  });
  return partial || detailFailed ? { vacancies, partial: true } : vacancies;
}

function decodeZohoHtml(value: string): string {
  return value
    .replace(/&quot;|&#34;/gi, '"')
    .replace(/&apos;|&#39;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&');
}

function decodeZohoScript(value: string): string {
  return value
    .replace(/\\x22/gi, '"')
    .replace(/\\u003c/gi, '<')
    .replace(/\\u003e/gi, '>')
    .replace(/\\u0026/gi, '&')
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '')
    .replace(/\\t/g, ' ')
    .replace(/\\(["'])/g, '$1')
    .replace(/\\\\/g, '\\');
}

function factorialDescription(html: string): string {
  const opening = /<div\b(?=[^>]*\bclass=["'][^"']*\bstyledText\b[^"']*["'])[^>]*>/i.exec(html);
  if (!opening || opening.index === undefined) return '';
  const start = opening.index + opening[0].length;
  const tags = /<\/?div\b[^>]*>/gi;
  tags.lastIndex = start;
  let depth = 1;
  let match: RegExpExecArray | null;
  while ((match = tags.exec(html)) !== null) {
    if (/^<\/div/i.test(match[0])) depth -= 1;
    else if (!/\/>$/.test(match[0])) depth += 1;
    if (depth === 0) return html.slice(start, match.index);
  }
  return '';
}


function gustoHtmlText(value: string): string {
  return decodeZohoHtml(value.replace(/<[^>]*>/g, ' '))
    .replace(/&nbsp;/gi, ' ')
    .replace(/&middot;/gi, '·')
    .replace(/\s+/g, ' ')
    .trim();
}

function elementInnerHtml(
  html: string,
  tagName: string,
  opening: RegExpExecArray,
): { content: string; end: number } | undefined {
  if (opening.index === undefined) return undefined;
  const start = opening.index + opening[0].length;
  const tags = new RegExp('</?' + tagName + '\\b[^>]*>', 'gi');
  tags.lastIndex = start;
  let depth = 1;
  let match: RegExpExecArray | null;
  while ((match = tags.exec(html)) !== null) {
    if (/^<\//.test(match[0])) depth -= 1;
    else if (!/\/>$/.test(match[0])) depth += 1;
    if (depth === 0) return { content: html.slice(start, match.index), end: tags.lastIndex };
  }
  return undefined;
}

function gustoDescription(html: string): string {
  let summary = '';
  const h1 = /<h1\b[^>]*>[\s\S]*?<\/h1>/i.exec(html);
  if (h1 && h1.index !== undefined) {
    const tail = html.slice(h1.index + h1[0].length);
    const next = /<(div|section|p)\b[^>]*>/i.exec(tail);
    if (next?.[1]) {
      const block = elementInnerHtml(tail, next[1], next);
      if (block && !/<h[34]\b/i.test(block.content)) summary = block.content;
    }
  }

  let description = '';
  const headings = /<h([34])\b[^>]*>([\s\S]*?)<\/h\1>/gi;
  for (const match of html.matchAll(headings)) {
    if (gustoHtmlText(match[2] ?? '').toLowerCase() !== 'description') continue;
    const index = match.index ?? 0;
    const tail = html.slice(index + match[0].length);
    const rich = /<div\b(?=[^>]*\bclass=["'][^"']*\brich-text-container\b[^"']*["'])[^>]*>/i.exec(tail);
    if (rich) description = elementInnerHtml(tail, 'div', rich)?.content ?? '';
    break;
  }
  return [summary, description].filter(Boolean).join('\n');
}

function gustoListingCards(html: string, pageUrl: URL): {
  id: string;
  url: string;
  title: string;
  location: string;
  employmentType: string;
}[] {
  const cards: {
    id: string;
    url: string;
    title: string;
    location: string;
    employmentType: string;
  }[] = [];
  const seen = new Set<string>();
  const anchors = /<a\b[^>]*href=["']([^"']*\/postings\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  for (const match of html.matchAll(anchors)) {
    let url: URL;
    try {
      url = new URL((match[1] ?? '').replace(/&amp;/g, '&'), pageUrl);
    } catch {
      continue;
    }
    if (url.hostname.toLowerCase() !== 'jobs.gusto.com') continue;
    const id = /\/postings\/[^/]+-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\/|$)/i.exec(url.pathname)?.[1];
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const card = match[2] ?? '';
    const title = gustoHtmlText(/<h3\b[^>]*>([\s\S]*?)<\/h3>/i.exec(card)?.[1] ?? '');
    const paragraphs = [...card.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)].map((item) => gustoHtmlText(item[1] ?? ''));
    const meta = paragraphs[1] ?? '';
    const parts = meta.split('·').map((part) => part.trim()).filter(Boolean);
    cards.push({
      id,
      url: url.toString(),
      title,
      location: paragraphs[0] ?? '',
      employmentType: parts[parts.length - 1] ?? '',
    });
  }
  return cards;
}


function paycorPostingLinks(html: string, board: string): { id: string; url: string }[] {
  const links = new Map<string, { id: string; url: string }>();
  const base = new URL('https://recruitingbypaycor.com/');
  const anchors = /<a\b[^>]*href=["']([^"']+)["'][^>]*>/gi;
  for (const match of html.matchAll(anchors)) {
    let url: URL;
    try {
      url = new URL((match[1] ?? '').replace(/&amp;/g, '&'), base);
    } catch {
      continue;
    }
    if (
      url.hostname.toLowerCase() !== base.hostname ||
      !url.pathname.toLowerCase().endsWith('/jobintroduction.action')
    ) continue;
    const clientId = url.searchParams.get('clientId') ?? '';
    const id = url.searchParams.get('id') ?? '';
    if (!id || clientId.toLowerCase() !== board.toLowerCase() || links.has(id)) continue;
    const canonical = new URL('https://recruitingbypaycor.com/career/JobIntroduction.action');
    canonical.searchParams.set('clientId', board);
    canonical.searchParams.set('id', id);
    links.set(id, { id, url: canonical.toString() });
  }
  return [...links.values()];
}

function paycorElementInner(html: string, id: string): string {
  const pattern = new RegExp('<([a-z][a-z0-9:-]*)\\b[^>]*\\bid="' + id + '"[^>]*>', 'i');
  const opening = pattern.exec(html);
  if (!opening?.[1]) return '';
  return elementInnerHtml(html, opening[1], opening)?.content ?? '';
}

function paycorFieldValue(html: string, id: string): string {
  const inner = paycorElementInner(html, id);
  const withoutLabel = inner.replace(/^\s*<b\b[^>]*>[\s\S]*?:<\/b>\s*(?:&nbsp;|&#160;)?/i, '');
  return gustoHtmlText(withoutLabel);
}


function taleoSearchBody(page: number): Record<string, unknown> {
  return {
    multilineEnabled: false,
    sortingSelection: { sortBySelectionParam: '3', ascendingSortingOrder: false },
    fieldData: {},
    filterSelectionParam: { searchFilterSelections: [] },
    advancedSearchFiltersSelectionParam: { searchFilterSelections: [] },
    pageNo: page,
  };
}

function taleoDescriptionFromHtml(html: string): string {
  const input = /<input\b[^>]*name=["']initialHistory["'][^>]*>/i.exec(html)?.[0];
  const value = input ? /\bvalue=["']([^"']*)["']/i.exec(input)?.[1] : undefined;
  if (!value) return '';
  const history = decodeZohoHtml(value);
  const marker = history.indexOf('!*!');
  if (marker < 0) return '';
  const after = history.slice(marker + 3).split('!|!')[0] ?? '';
  try {
    return decodeURIComponent(after.replace(/%(?![0-9a-f]{2})/gi, '%25'));
  } catch {
    return '';
  }
}


let workstreamRequestQueue: Promise<void> = Promise.resolve();
let workstreamNextRequestAt = 0;

async function paceWorkstreamRequest(deps: MultiSourceFetcherDeps): Promise<void> {
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? defaultSleep;
  const queued = workstreamRequestQueue.then(async () => {
    const delay = Math.max(0, workstreamNextRequestAt - now());
    if (delay > 0) await sleep(delay);
    workstreamNextRequestAt = now() + 1_000;
  });
  workstreamRequestQueue = queued.then(() => undefined, () => undefined);
  await queued;
}

let recruiterflowNextRequestAt = 0;
let recruiterflowRequestQueue = Promise.resolve();

async function paceRecruiterflowRequest(deps: MultiSourceFetcherDeps): Promise<void> {
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? defaultSleep;
  const queued = recruiterflowRequestQueue.then(async () => {
    const delay = Math.max(0, recruiterflowNextRequestAt - now());
    if (delay > 0) await sleep(delay);
    recruiterflowNextRequestAt = now() + 1_000;
  });
  recruiterflowRequestQueue = queued.then(() => undefined, () => undefined);
  await queued;
}

let covetoNextRequestAt = 0;
let covetoRequestQueue = Promise.resolve();

async function paceCovetoRequest(deps: MultiSourceFetcherDeps): Promise<void> {
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? defaultSleep;
  const queued = covetoRequestQueue.then(async () => {
    const delay = Math.max(0, covetoNextRequestAt - now());
    if (delay > 0) await sleep(delay);
    covetoNextRequestAt = now() + 1_000;
  });
  covetoRequestQueue = queued.then(() => undefined, () => undefined);
  await queued;
}

async function fetchWorkstreamHtml(url: string, deps: MultiSourceFetcherDeps): Promise<string> {
  await paceWorkstreamRequest(deps);
  return fetchAtsHtmlPage(url, deps);
}

function workstreamListingCards(
  html: string,
  base: URL,
  board: string,
): { id: string; url: string; title: string; location: string; employmentType: string }[] {
  const cards: { id: string; url: string; title: string; location: string; employmentType: string }[] = [];
  const seen = new Set<string>();
  const anchors = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  for (const match of html.matchAll(anchors)) {
    let url: URL;
    try {
      url = new URL((match[1] ?? '').replace(/&amp;/g, '&'), base);
    } catch {
      continue;
    }
    const parts = url.pathname.split('/').filter(Boolean);
    if (
      url.hostname.toLowerCase() !== 'www.workstream.us' ||
      parts.length !== 5 ||
      parts[0]?.toLowerCase() !== 'j' ||
      parts[1]?.toLowerCase() !== board.toLowerCase()
    ) continue;
    const id = /-([0-9a-f]{8})$/i.exec(parts[4] ?? '')?.[1];
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const card = match[2] ?? '';
    const title = gustoHtmlText(/<h3\b[^>]*>([\s\S]*?)<\/h3>/i.exec(card)?.[1] ?? card);
    const addressOpen = /<([a-z][a-z0-9:-]*)\b(?=[^>]*\bclass=["'][^"']*\bposition-address\b[^"']*["'])[^>]*>/i.exec(card);
    const location = addressOpen?.[1] ? gustoHtmlText(elementInnerHtml(card, addressOpen[1], addressOpen)?.content ?? '') : '';
    const tags = [...card.matchAll(/<span\b(?=[^>]*\bclass=["'][^"']*\btag\b[^"']*["'])[^>]*>([\s\S]*?)<\/span>/gi)]
      .map((item) => gustoHtmlText(item[1] ?? ''));
    url.search = '';
    url.hash = '';
    cards.push({
      id,
      url: url.toString(),
      title,
      location,
      employmentType: tags.length === 1 ? tags[0]! : '',
    });
  }
  return cards;
}

function workstreamDescription(html: string): string {
  const opening = /<([a-z][a-z0-9:-]*)\b(?=[^>]*\bclass=["'][^"']*\bposition-rich-text-content\b[^"']*["'])[^>]*>/i.exec(html);
  return opening?.[1] ? elementInnerHtml(html, opening[1], opening)?.content ?? '' : '';
}


function applitrackWritten(body: string): { markup: string; complete: boolean } {
  const call = "document.write('";
  let rest = body;
  let markup = '';
  for (;;) {
    const start = rest.indexOf(call);
    if (start < 0) return { markup, complete: true };
    rest = rest.slice(start + call.length);
    let closed = false;
    for (let i = 0; i < rest.length; i += 1) {
      const char = rest[i]!;
      if (char === '\\' && i + 1 < rest.length) {
        markup += rest[i + 1]!;
        i += 1;
        continue;
      }
      if (char === "'") {
        rest = rest.slice(i + 1);
        closed = true;
        break;
      }
      markup += char;
    }
    if (!closed) return { markup, complete: false };
  }
}

async function fetchApplitrackPage(url: string): Promise<string> {
  const body = await withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) => {
    const response = await fetch(url, {
      headers: { ...FETCH_HEADERS, Accept: 'text/html,application/javascript,*/*' },
      signal,
    });
    if (!response.ok) throw unreachableError(response);
    return new TextDecoder('windows-1252').decode(await response.arrayBuffer());
  });
  const result = applitrackWritten(body);
  if (!result.complete) throw new Error('applitrack: Output.asp document.write payload was truncated');
  return result.markup;
}

function applitrackListing(markup: string): { id: string; title: string }[] {
  const postings: { id: string; title: string }[] = [];
  const seen = new Set<string>();
  const titles = /<span\b(?=[^>]*\bclass=["'][^"']*\btitle\b[^"']*["'])[^>]*>/gi;
  for (const opening of markup.matchAll(titles)) {
    const block = elementInnerHtml(markup, 'span', opening);
    if (!block) continue;
    const id = /AppliTrackJobId(?:=|%3D)(\d+)/i.exec(block.content)?.[1];
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const titleHtml = block.content.replace(/<a\b[^>]*>[\s\S]*?<\/a>/gi, '');
    const title = gustoHtmlText(titleHtml);
    if (title) postings.push({ id, title });
  }
  return postings;
}

function applitrackBlock(markup: string, id: string): string {
  const openings = /<([a-z][a-z0-9:-]*)\b[^>]*>/gi;
  for (const opening of markup.matchAll(openings)) {
    const attribute = /\bid=["']([^"']+)["']/i.exec(opening[0])?.[1];
    if (!attribute?.startsWith('p' + id + '_') || !opening[1]) continue;
    return elementInnerHtml(markup, opening[1], opening)?.content ?? '';
  }
  return '';
}

function applitrackField(block: string, label: string): string {
  const labels = /<span\b(?=[^>]*\bclass=["'][^"']*\blabel\b[^"']*["'])[^>]*>([\s\S]*?)<\/span>/gi;
  for (const match of block.matchAll(labels)) {
    if (gustoHtmlText(match[1] ?? '').replace(/:\s*$/, '').trim().toLowerCase() !== label.toLowerCase()) continue;
    const start = match.index ?? 0;
    const before = block.slice(0, start);
    const listStart = before.lastIndexOf('<li');
    const listEnd = block.indexOf('</li>', start);
    const row = listStart >= 0 && listEnd >= 0 ? block.slice(listStart, listEnd + 5) : block.slice(start + match[0].length);
    const value = /<span\b(?=[^>]*\bclass=["'][^"']*\bnormal\b[^"']*["'])[^>]*>([\s\S]*?)<\/span>/i.exec(row)?.[1];
    return gustoHtmlText(value ?? '');
  }
  return '';
}

function applitrackDescription(block: string): string {
  const spans = /<span\b(?=[^>]*\bclass=["'][^"']*\bnormal\b[^"']*["'])[^>]*>([\s\S]*?)<\/span>/gi;
  for (const match of block.matchAll(spans)) {
    const start = match.index ?? 0;
    const before = block.slice(0, start);
    if (before.lastIndexOf('<li') > before.lastIndexOf('</li>')) continue;
    return match[1] ?? '';
  }
  return '';
}

async function fetchJibeBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9.-]+$/i.test(board) || !board.includes('.')) {
    throw new Error('jibe: board must be the public careers-site host');
  }
  const postings = new Map<string, unknown>();
  let total = Number.POSITIVE_INFINITY;
  let observedAt = new Date().toISOString();
  let partial = false;
  for (let page = 1; page <= 100 && postings.size < total; page += 1) {
    const url = 'https://' + board + '/api/jobs?page=' + page + '&limit=100';
    try {
      const result = await fetchJsonPayload({ url }, deps.fetchWithStealth);
      observedAt = result.observedAt;
      const response = objectRecord(result.payload);
      const rows = Array.isArray(response.jobs) ? response.jobs : [];
      const reportedTotal = Number(response.totalCount);
      total = Number.isFinite(reportedTotal) ? reportedTotal : total;
      if (rows.length === 0) break;
      for (const row of rows) {
        const job = objectRecord(objectRecord(row).data ?? row);
        const id = gupyText(job.slug) || gupyText(job.req_id);
        if (id) postings.set(id, row);
        else partial = true;
      }
    } catch (error: unknown) {
      if (page === 1) throw error;
      partial = true;
      break;
    }
  }
  if (postings.size < total) partial = true;
  const vacancies = normalizeJsonSource(source.id, [...postings.values()], {
    observedAt,
    sourceName: source.name,
    sourceUrl: source.targetUrl,
  });
  return partial ? { vacancies, partial: true } : vacancies;
}

async function fetchKekaBoard(
  source: VacancySourceConfig,
  board: string,
): Promise<UnifiedVacancy[]> {
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(board)) throw new Error('keka: invalid tenant slug');
  const result = await fetchJsonPayload({ url: source.targetUrl || `https://${board}.keka.com/careers/api/jobs/default/active` });
  return normalizeJsonSource(source.id, result.payload, {
    observedAt: result.observedAt,
    sourceName: source.name,
    sourceUrl: source.targetUrl,
  });
}

async function fetchCornerstoneBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(board)) throw new Error('cornerstone: board must be a tenant slug');
  const homeUrl = 'https://' + board + '.csod.com/ux/ats/careersite/1/home?c=' + encodeURIComponent(board);
  const home = await fetchAtsHtmlPage(homeUrl, deps);
  const cloud = /"endpoints"\s*:\s*\{[^}]*"cloud"\s*:\s*"(https?:\/\/[^"]+)"/i.exec(home)?.[1];
  const token = /"token"\s*:\s*"(eyJ[^"]+)"/i.exec(home)?.[1];
  if (!cloud || !token) throw new Error('cornerstone: career portal did not expose its API token');
  const cultureId = Number(/"cultureID"\s*:\s*(\d+)/i.exec(home)?.[1]) || 1;
  const cultureName = /"cultureName"\s*:\s*"([^"]+)"/i.exec(home)?.[1] || 'en-US';
  const apiUrl = cloud.replace(/\/+$/, '') + '/rec-job-search/external/jobs';
  const requisitions = new Map<string, Record<string, unknown>>();
  let partial = false;

  for (let site = 1; site <= 40; site += 1) {
    let siteTotal = Number.POSITIVE_INFINITY;
    let siteRows = 0;
    for (let pageNumber = 1; pageNumber <= 100 && siteRows < siteTotal; pageNumber += 1) {
      if (pageNumber > 1 || site > 1) await (deps.sleep ?? defaultSleep)(100);
      let result: { payload: unknown; observedAt: string };
      try {
        result = await fetchJsonPayload({
          url: apiUrl,
          method: 'POST',
          headers: { Authorization: 'Bearer ' + token },
          body: {
            careerSiteId: site,
            careerSitePageId: site,
            pageNumber,
            pageSize: 100,
            cultureId,
            cultureName,
            searchText: '',
            states: [],
            countryCodes: [],
            cities: [],
            customFieldCheckboxKeys: [],
            customFieldDropdowns: [],
            customFieldRadios: [],
          },
        }, deps.fetchWithStealth);
      } catch (error: unknown) {
        if (site === 1 && pageNumber === 1) throw error;
        partial = true;
        break;
      }
      const data = objectRecord(objectRecord(result.payload).data);
      const rows = Array.isArray(data.requisitions) ? data.requisitions : [];
      const reportedTotal = Number(data.totalCount);
      siteTotal = Number.isFinite(reportedTotal) ? reportedTotal : siteRows + rows.length;
      if (rows.length === 0) break;
      siteRows += rows.length;
      for (const item of rows) {
        const job = objectRecord(item);
        const id = gupyText(job.requisitionId);
        if (id) requisitions.set(id, { ...job, careerSiteId: site });
        else partial = true;
      }
      if (pageNumber === 100 && siteRows < siteTotal) partial = true;
    }
  }

  const records = [...requisitions.values()].map((job) => {
    const id = gupyText(job.requisitionId);
    const site = gupyText(job.careerSiteId) || '1';
    const locations = Array.isArray(job.locations) ? job.locations : [];
    const location = [...new Set(locations.map((value) => {
      const place = objectRecord(value);
      return [gupyText(place.city), gupyText(place.country)].filter(Boolean).join(', ');
    }).filter(Boolean))].join('; ');
    return {
      externalId: id,
      title: gupyText(job.displayJobTitle),
      location,
      description: gupyText(job.externalDescription) || gupyText(job.displayJobTitle),
      url: 'https://' + board + '.csod.com/ux/ats/careersite/' + site + '/home/requisition/' + encodeURIComponent(id) + '?c=' + encodeURIComponent(board),
      postingEffectiveDate: gupyText(job.postingEffectiveDate),
    };
  });
  const vacancies = normalizeJsonSource(source.id, records, {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: apiUrl,
  });
  return partial ? { vacancies, partial: true } : vacancies;
}

async function fetchApplitrackBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9_-]+$/i.test(board)) throw new Error('applitrack: invalid tenant slug');
  const directory = 'https://www.applitrack.com/' + encodeURIComponent(board) + '/onlineapp/jobpostings/';
  const listingUrl = directory + 'Output.asp?AppliTrackLayoutMode=condensed&all=1';
  const markup = await fetchApplitrackPage(listingUrl);
  const postings = applitrackListing(markup);
  const records: unknown[] = new Array(postings.length);
  let cursor = 0;
  let partial = postings.length === 0 && !/no (?:current )?(?:job postings|vacancies|positions)/i.test(gustoHtmlText(markup));
  const detailWorker = async () => {
    while (cursor < postings.length) {
      const index = cursor++;
      const posting = postings[index]!;
      const known = deps.getKnownVacancy?.(source.id + ':' + posting.id);
      const knownDescription =
        known?.fullDescription ||
        (known?.description && known.description !== known.title ? known.description : '');
      const url = directory + 'view.asp?AppliTrackJobId=' + encodeURIComponent(posting.id);
      if (known && knownDescription) {
        records[index] = {
          externalId: posting.id,
          title: posting.title || known.title,
          location: known.location,
          description: known.description,
          url,
          publishedAt: known.publishedAt,
        };
        continue;
      }
      try {
        const detailMarkup = await fetchApplitrackPage(directory + 'Output.asp?AppliTrackJobId=' + encodeURIComponent(posting.id));
        const block = applitrackBlock(detailMarkup, posting.id);
        const description = applitrackDescription(block);
        const location = applitrackField(block, 'Location');
        const postedAt = applitrackField(block, 'Date Posted');
        if (!description) partial = true;
        records[index] = {
          externalId: posting.id,
          title: posting.title,
          location,
          description: description || posting.title,
          url,
          publishedAt: postedAt,
        };
      } catch {
        partial = true;
        records[index] = { externalId: posting.id, title: posting.title, description: posting.title, url };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(2, postings.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, records.filter(Boolean), {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: listingUrl,
  });
  return partial ? { vacancies, partial: true } : vacancies;
}

function pandapeCards(html: string, base: URL): { id: string; url: string; title: string }[] {
  const cards: { id: string; url: string; title: string }[] = [];
  const seen = new Set<string>();
  const anchors = /<a\b[^>]*>/gi;
  for (const opening of html.matchAll(anchors)) {
    const tag = opening[0];
    const className = /\bclass=["']([^"']*)["']/i.exec(tag)?.[1] ?? '';
    if (!className.split(/\s+/).includes('card-vacancy')) continue;
    const href = /\bhref=["']([^"']+)["']/i.exec(tag)?.[1];
    if (!href || opening.index === undefined) continue;
    const end = html.indexOf('</a>', opening.index + tag.length);
    if (end < 0) continue;
    const id = /^\/Detail\/(\d+)\/?$/i.exec(new URL(href.replace(/&amp;/g, '&'), base).pathname)?.[1];
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const card = html.slice(opening.index + tag.length, end);
    const title = gustoHtmlText(/<h3\b[^>]*>([\s\S]*?)<\/h3>/i.exec(card)?.[1] ?? '');
    if (title) cards.push({ id, url: new URL('/Detail/' + encodeURIComponent(id), base).toString(), title });
  }
  return cards;
}

async function fetchPandapeBoard(
  source: VacancySourceConfig,
  provider: 'pandape' | 'pandapelatam',
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(board)) throw new Error('pandape: board must be a tenant slug');
  const host = provider === 'pandape' ? 'pandape.infojobs.com.br' : 'pandape.computrabajo.com';
  const base = new URL('https://' + board + '.' + host + '/');
  const listingUrl = new URL('/ListVacancies', base).toString();
  const cards = new Map<string, { id: string; url: string; title: string }>();
  let total = -1;
  let last = false;

  for (let pageNumber = 1; pageNumber <= 500; pageNumber += 1) {
    await paceWorkstreamRequest(deps);
    const form = new URLSearchParams({ PageNumber: String(pageNumber), PageSize: '20' });
    const result = await withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) => {
      const response = await fetch(listingUrl, {
        method: 'POST',
        headers: {
          ...FETCH_HEADERS,
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: form.toString(),
        signal,
      });
      if (!response.ok) throw unreachableError(response);
      return objectRecord(JSON.parse(await readAtsBody(response)));
    });
    const subtotal = Number(result.subtotal);
    if (!Number.isFinite(subtotal) || typeof result.isLast !== 'boolean' || typeof result.view !== 'string') {
      throw new Error('pandape: listing page omitted completeness fields');
    }
    if (total < 0) {
      total = subtotal;
      if (total > 10_000) throw new Error('pandape: listing exceeds the public 10,000-vacancy window');
    }
    const pageCards = pandapeCards(result.view, base);
    for (const card of pageCards) if (!cards.has(card.id)) cards.set(card.id, card);
    last = result.isLast;
    if (last) {
      if (cards.size < total) throw new Error('pandape: final listing is shorter than its stated subtotal');
      break;
    }
    if (pageCards.length === 0) throw new Error('pandape: listing page was empty before isLast');
    if (pageNumber === 500) throw new Error('pandape: listing reached the 500-page safety ceiling');
  }

  const items = [...cards.values()];
  const records: unknown[] = new Array(items.length);
  const unknown: { index: number; card: (typeof items)[number] }[] = [];
  let partial = false;
  for (const [index, card] of items.entries()) {
    const known = deps.getKnownVacancy?.(source.id + ':' + card.id);
    const knownDescription =
      known?.fullDescription ||
      (known?.description && known.description !== known.title ? known.description : '');
    if (known && knownDescription) {
      records[index] = {
        externalId: card.id,
        title: known.title || card.title,
        location: known.location,
        description: known.description,
        url: card.url,
        publishedAt: known.publishedAt,
      };
    } else {
      unknown.push({ index, card });
    }
  }
  const selected = unknown.slice(0, 100);
  if (selected.length < unknown.length) partial = true;
  let cursor = 0;
  const detailWorker = async () => {
    while (cursor < selected.length) {
      const { index, card } = selected[cursor++]!;
      try {
        await paceWorkstreamRequest(deps);
        const html = await fetchAtsHtmlPage(card.url, deps);
        const posting = readJsonLdPostings(html)[0];
        let description = posting?.description || '';
        if (!description) {
          const container = paycorElementInner(html, 'description');
          const rich = /<div\b(?=[^>]*\bclass=["'][^"']*\border-1\b[^"']*["'])[^>]*>/i.exec(container);
          description = rich ? elementInnerHtml(container, 'div', rich)?.content ?? '' : '';
        }
        if (!description) partial = true;
        const idInput = /<input\b[^>]*id=["']HdnIdVacancy["'][^>]*value=["']([^"']+)["']/i.exec(html)?.[1];
        if (provider === 'pandape' && idInput && idInput !== card.id) {
          partial = true;
          continue;
        }
        records[index] = {
          externalId: card.id,
          title: posting?.title || card.title,
          location: posting?.location || '',
          description: description || card.title,
          url: card.url,
          publishedAt: posting?.datePosted,
        };
      } catch {
        partial = true;
        records[index] = {
          externalId: card.id,
          title: card.title,
          description: card.title,
          url: card.url,
        };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(2, selected.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, records.filter(Boolean), {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: listingUrl,
  });
  return partial ? { vacancies, partial: true } : vacancies;
}

async function fetchJobAppNetworkBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  const clientId = Number(board);
  if (!Number.isInteger(clientId) || clientId <= 0) throw new Error('jobappnetwork: board must be a positive numeric client id');
  const url = 'https://prod-kong.internal.talentreef.com/apply/proxy-es/search-en-us/posting/_search';
  const pageSize = 100;
  const postings = new Map<string, unknown>();
  let total = Number.POSITIVE_INFINITY;
  let observedAt = new Date().toISOString();
  let partial = false;

  for (let from = 0, page = 0; page < 500 && from < total; from += pageSize, page += 1) {
    try {
      const result = await fetchJsonPayload({
        url,
        method: 'POST',
        body: {
          query: {
            bool: {
              filter: [
                { term: { clientId } },
                { term: { internalOrExternal: 'externalOnly' } },
              ],
            },
          },
          from,
          size: pageSize,
        },
      }, deps.fetchWithStealth);
      observedAt = result.observedAt;
      const hits = objectRecord(objectRecord(result.payload).hits);
      const rows = Array.isArray(hits.hits) ? hits.hits : [];
      const totalValue = hits.total;
      const reportedTotal = typeof totalValue === 'number' ? totalValue : Number(objectRecord(totalValue).value);
      if (Number.isFinite(reportedTotal)) total = reportedTotal;
      if (rows.length === 0) break;
      for (const row of rows) {
        const posting = objectRecord(objectRecord(row)._source ?? row);
        const id = gupyText(posting.jobId);
        if (id) postings.set(id, { _source: posting });
        else partial = true;
      }
      if (from + rows.length >= total) break;
    } catch (error: unknown) {
      if (from === 0) throw error;
      partial = true;
      break;
    }
  }
  if (postings.size < total) partial = true;
  const vacancies = normalizeJsonSource(source.id, [...postings.values()], {
    observedAt,
    sourceName: source.name,
    sourceUrl: url,
  });
  return partial ? { vacancies, partial: true } : vacancies;
}

async function fetchSoftgardenBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  const feedUrl = `https://${encodeURIComponent(board)}.career.softgarden.de/jobs.feed.json`;
  try {
    const result = await fetchJsonPayload({ url: feedUrl }, deps.fetchWithStealth);
    const payload = objectRecord(result.payload);
    if (Array.isArray(payload.dataFeedElement)) {
      const rows = payload.dataFeedElement as unknown[];
      const hasMissingId = rows.some((item) => {
        const posting = objectRecord(objectRecord(item).item);
        return !gupyText(objectRecord(posting.identifier).value);
      });
      const vacancies = normalizeJsonSource(source.id, result.payload, {
        observedAt: result.observedAt,
        sourceName: source.name,
        sourceUrl: feedUrl,
      });
      return hasMissingId ? { vacancies, partial: true } : vacancies;
    }
  } catch {
    // Some tenants publish the legacy HTML board instead of the JSON DataFeed.
  }
  const fallbackSource = { ...source, targetUrl: `https://${encodeURIComponent(board)}.softgarden.io/` };
  const fallback = await fetchAtsHtmlBoard(fallbackSource, 'softgarden', board, deps);
  return Array.isArray(fallback)
    ? { vacancies: fallback, partial: true }
    : { ...fallback, partial: true };
}

async function fetchWorkstreamBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[0-9a-f]{8}$/i.test(board)) throw new Error('workstream: board must be an 8-character employer id');
  const askedUrl = source.targetUrl;
  const firstHtml = await fetchWorkstreamHtml(askedUrl, deps);
  const searchBaseValue = /var\s+searchBaseUrl\s*=\s*['"]([^'"]+)['"]/i.exec(firstHtml)?.[1];
  if (!searchBaseValue) throw new Error('workstream: listing page did not state searchBaseUrl');
  const searchBase = new URL(searchBaseValue, askedUrl);
  if (searchBase.hostname.toLowerCase() !== 'www.workstream.us') {
    throw new Error('workstream: listing base is outside the public careers host');
  }
  let listingBaseHtml = firstHtml;
  if (searchBase.href !== new URL(askedUrl).href) {
    listingBaseHtml = await fetchWorkstreamHtml(searchBase.href, deps);
  }

  const totalPagesValue = Number(/var\s+totalPages\s*=\s*(\d+)/i.exec(listingBaseHtml)?.[1]);
  const statedPages = Number.isInteger(totalPagesValue) && totalPagesValue > 0 && totalPagesValue <= 200;
  const maxPages = statedPages ? totalPagesValue : 200;
  const postings = new Map<string, { id: string; url: string; title: string; location: string; employmentType: string }>();
  let complete = false;
  for (let page = 1; page <= maxPages; page += 1) {
    let html: string;
    if (page === 1) html = listingBaseHtml;
    else {
      const pageUrl = new URL(searchBase);
      pageUrl.searchParams.set('page', String(page));
      html = await fetchWorkstreamHtml(pageUrl.toString(), deps);
    }
    const cards = workstreamListingCards(html, searchBase, board);
    for (const card of cards) if (!postings.has(card.id)) postings.set(card.id, card);
    if (cards.length === 0) {
      complete = true;
      break;
    }
    if (statedPages && page === maxPages) complete = true;
  }
  if (!complete) throw new Error('workstream: listing reached the 200-page ceiling before proving completion');

  const cards = [...postings.values()];
  const records: unknown[] = new Array(cards.length);
  const unknown: { index: number; card: (typeof cards)[number] }[] = [];
  let partial = false;
  for (const [index, card] of cards.entries()) {
    const known = deps.getKnownVacancy?.(source.id + ':' + card.id);
    const knownDescription =
      known?.fullDescription ||
      (known?.description && known.description !== known.title ? known.description : '');
    if (known && knownDescription) {
      records[index] = {
        externalId: card.id,
        title: card.title || known.title,
        location: card.location || known.location,
        employmentType: card.employmentType || known.employmentType,
        description: known.description,
        url: card.url,
        publishedAt: known.publishedAt,
      };
    } else {
      unknown.push({ index, card });
    }
  }
  const selected = unknown.slice(0, 100);
  if (selected.length < unknown.length) partial = true;
  let cursor = 0;
  const detailWorker = async () => {
    while (cursor < selected.length) {
      const { index, card } = selected[cursor++]!;
      if (!card.title) {
        partial = true;
        continue;
      }
      try {
        const html = await fetchWorkstreamHtml(card.url, deps);
        const description = workstreamDescription(html);
        if (!description) partial = true;
        records[index] = {
          externalId: card.id,
          title: card.title,
          location: card.location,
          employmentType: card.employmentType,
          description: description ? description + (card.employmentType ? '<p>Schedule: ' + card.employmentType + '</p>' : '') : card.title,
          url: card.url,
        };
      } catch {
        partial = true;
        records[index] = {
          externalId: card.id,
          title: card.title,
          location: card.location,
          employmentType: card.employmentType,
          description: card.title,
          url: card.url,
        };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(2, selected.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, records.filter(Boolean), {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: searchBase.toString(),
  });
  return partial ? { vacancies, partial: true } : vacancies;
}

async function fetchHrmdirectBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9._-]+$/i.test(board)) throw new Error('hrmdirect: invalid tenant slug');
  const careersUrl = 'https://apply.clearcompany.com/' + encodeURIComponent(board);
  const careersHtml = await fetchAtsHtmlPage(source.targetUrl || careersUrl, deps);
  const siteId = /data-site-id=["']([^"']+)["']/i.exec(careersHtml)?.[1];
  if (!siteId) throw new Error('hrmdirect: career page did not expose a site id');

  const endpoint = 'https://careers-api.clearcompany.com/v1/' + encodeURIComponent(siteId) + '?pageIndex=0&pageSize=20000';
  const result = await fetchJsonPayload({ url: endpoint }, deps.fetchWithStealth);
  const payload = objectRecord(result.payload);
  if (!Array.isArray(payload.results)) throw new Error('hrmdirect: API response did not contain results');
  const rows = payload.results;
  const total = Number(payload.totalCount);
  if (!Number.isFinite(total) || rows.length < total) {
    throw new Error('hrmdirect: one-page response did not cover the stated total');
  }
  const records = rows.map((item) => {
    const job = objectRecord(item);
    const id = gupyText(job.id);
    return {
      ...job,
      externalId: id,
      url: 'https://apply.clearcompany.com/' + encodeURIComponent(board) + '?jobId=' + encodeURIComponent(id),
    };
  });
  const invalid = records.some((item) => !gupyText(objectRecord(item).externalId) || !gupyText(objectRecord(item).positionTitle));
  const vacancies = normalizeJsonSource(source.id, records, {
    observedAt: result.observedAt,
    sourceName: source.name,
    sourceUrl: endpoint,
  });
  return invalid ? { vacancies, partial: true } : vacancies;
}

async function fetchPhenomBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9.-]+$/i.test(board) || !board.includes('.')) {
    throw new Error('phenom: board must be the career-site host');
  }
  const endpoint = 'https://' + board + '/widgets';
  const page = async (
    from: number,
    filter?: Record<string, string[]>,
    withStates = false,
  ): Promise<{ total: number; jobs: unknown[]; states: Record<string, number> }> => {
    const body: Record<string, unknown> = {
      deviceType: 'desktop',
      ddoKey: 'refineSearch',
      jobs: true,
      from,
      size: 500,
    };
    if (filter) body.selected_fields = filter;
    if (withStates) {
      body.counts = true;
      body.all_fields = ['state'];
    }
    const result = await fetchJsonPayload(
      { url: endpoint, method: 'POST', body },
      deps.fetchWithStealth,
    );
    const refine = objectRecord(objectRecord(result.payload).refineSearch);
    const data = objectRecord(refine.data);
    const total = typeof refine.totalHits === 'number' ? refine.totalHits : -1;
    const jobs = Array.isArray(data.jobs) ? data.jobs : [];
    const states: Record<string, number> = {};
    for (const aggregation of Array.isArray(data.aggregations) ? data.aggregations : []) {
      const row = objectRecord(aggregation);
      if (row.field !== 'state') continue;
      for (const [state, count] of Object.entries(objectRecord(row.value))) {
        const numeric = Number(count);
        if (Number.isFinite(numeric)) states[state] = numeric;
      }
    }
    return { total, jobs, states };
  };
  const pause = deps.sleep ?? defaultSleep;
  const first = await page(0, undefined, true);
  if (first.total < 0) throw new Error('phenom: listing omitted totalHits');

  // Phenom ordering is unstable, so one walk cannot prove an exhaustive board snapshot.
  let listingPartial = true;
  const listed: unknown[] = [];
  if (first.total <= 10_000) {
    listed.push(...first.jobs);
    let offset = first.jobs.length;
    for (let pageNumber = 1; offset < first.total && pageNumber <= 100; pageNumber += 1) {
      await pause(150);
      const next = await page(offset);
      if (next.jobs.length === 0) {
        listingPartial = offset < first.total;
        break;
      }
      listed.push(...next.jobs);
      offset += next.jobs.length;
    }
    if (offset < first.total) listingPartial = true;
  } else {
    const states = Object.entries(first.states).sort(([a], [b]) => a.localeCompare(b));
    const accounted = states.reduce((sum, [, count]) => sum + count, 0);
    if (states.length === 0 || accounted < first.total) listingPartial = true;
    for (const [state, count] of states) {
      if (count > 9_500) {
        listingPartial = true;
        continue;
      }
      await pause(150);
      const firstSlice = await page(0, { state: [state] });
      if (firstSlice.total <= 0 || firstSlice.total > 9_500) {
        listingPartial = true;
        continue;
      }
      const slice = [...firstSlice.jobs];
      let offset = firstSlice.jobs.length;
      for (let pageNumber = 1; offset < firstSlice.total && pageNumber <= 20; pageNumber += 1) {
        await pause(150);
        const next = await page(offset, { state: [state] });
        if (next.jobs.length === 0) {
          listingPartial = true;
          break;
        }
        slice.push(...next.jobs);
        offset += next.jobs.length;
      }
      if (offset < firstSlice.total || offset < count) listingPartial = true;
      listed.push(...slice);
    }
  }

  const unique = new Map<string, Record<string, unknown>>();
  for (const item of listed) {
    const posting = objectRecord(item);
    const id = gupyText(posting.jobSeqNo);
    if (id) unique.set(id, posting);
  }
  const unknown: { id: string; posting: Record<string, unknown> }[] = [];
  const records = new Map<string, Record<string, unknown>>();
  for (const [id, posting] of unique) {
    const known = deps.getKnownVacancy?.(source.id + ':' + id);
    const knownDescription =
      known?.fullDescription ||
      (known?.description && known.description !== known.title ? known.description : '');
    if (known && knownDescription) {
      records.set(id, {
        externalId: id,
        title: known.title || gupyText(posting.title),
        location: known.location || gupyText(posting.cityState),
        description: known.description,
        url: phenomJobUrl(board, gupyText(posting.locale), id),
        publishedAt: known.publishedAt,
      });
    } else {
      unknown.push({ id, posting });
    }
  }

  for (let i = unknown.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [unknown[i], unknown[j]] = [unknown[j]!, unknown[i]!];
  }
  const selected = unknown.slice(0, 300);
  if (selected.length < unknown.length) listingPartial = true;
  let cursor = 0;
  let detailFailed = false;
  const detailWorker = async () => {
    while (cursor < selected.length) {
      const index = cursor++;
      const { id, posting } = selected[index]!;
      const jobUrl = 'https://' + board + '/widgets';
      try {
        await pause(150);
        const result = await fetchJsonPayload({
          url: jobUrl,
          method: 'POST',
          body: {
            deviceType: 'desktop',
            ddoKey: 'jobDetail',
            pageName: 'job-details',
            jobSeqNo: id,
          },
        }, deps.fetchWithStealth);
        const job = objectRecord(
          objectRecord(objectRecord(result.payload).jobDetail).data,
        );
        const detail = objectRecord(job.job);
        const description = gupyText(detail.description);
        if (!description) detailFailed = true;
        records.set(id, {
          externalId: id,
          title: gupyText(posting.title) || gupyText(detail.title),
          location: gupyText(posting.cityState),
          description: description || gupyText(posting.title),
          url: phenomJobUrl(board, gupyText(posting.locale), id),
          publishedAt: gupyText(posting.postedDate),
        });
      } catch {
        detailFailed = true;
        records.set(id, {
          externalId: id,
          title: gupyText(posting.title),
          location: gupyText(posting.cityState),
          description: gupyText(posting.title),
          url: phenomJobUrl(board, gupyText(posting.locale), id),
          publishedAt: gupyText(posting.postedDate),
        });
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(2, selected.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, [...records.values()], {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: endpoint,
  });
  return listingPartial || detailFailed ? { vacancies, partial: true } : vacancies;
}

function phenomJobUrl(board: string, locale: string, id: string): string {
  const [language, country] = locale.split('_');
  if (language && country) {
    return 'https://' + board + '/' + country.toLowerCase() + '/' + language.toLowerCase() + '/job/' + encodeURIComponent(id);
  }
  return 'https://' + board + '/job/' + encodeURIComponent(id);
}

async function fetchTaleoBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  const [host, section, ...extra] = board.split('/');
  if (
    !host ||
    !section ||
    extra.length > 0 ||
    !/^[a-z0-9.-]+\.taleo\.net$/i.test(host) ||
    !/^[a-z0-9_-]+$/i.test(section)
  ) {
    throw new Error('taleo: board must be host/section on a public taleo.net host');
  }
  const sectionUrl = 'https://' + host + '/careersection/' + encodeURIComponent(section) + '/jobsearch.ftl?lang=en';
  const bootstrap = await withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) => {
    const response = await fetch(sectionUrl, {
      headers: { ...FETCH_HEADERS, Accept: 'text/html,application/xhtml+xml' },
      signal,
    });
    if (!response.ok) throw unreachableError(response);
    const html = await readAtsBody(response);
    const cookieHeaders = response.headers as Headers & { getSetCookie?: () => string[] };
    const cookie = (cookieHeaders.getSetCookie?.() ?? [response.headers.get('set-cookie') ?? ''])
      .map((value) => value.split(';', 1)[0] ?? '')
      .filter(Boolean)
      .join('; ');
    const portal = /portalNo:\s*'(\d+)'/.exec(html)?.[1];
    if (!portal) throw new Error('taleo: public careersection did not expose portalNo');
    return { cookie, portal };
  });
  const searchUrl = 'https://' + host + '/careersection/rest/jobboard/searchjobs?lang=en&portal=' + encodeURIComponent(bootstrap.portal);
  const postings: unknown[] = [];
  let reachedEnd = false;
  for (let page = 1; page <= 200; page += 1) {
    const result = await withRequestTimeout(JSON_SOURCE_TIMEOUT_MS, async (signal) => {
      const response = await fetch(searchUrl, {
        method: 'POST',
        headers: {
          ...FETCH_HEADERS,
          Accept: 'application/json',
          'Content-Type': 'application/json',
          tz: 'GMT+00:00',
          tzname: 'UTC',
          ...(bootstrap.cookie ? { Cookie: bootstrap.cookie } : {}),
        },
        body: JSON.stringify(taleoSearchBody(page)),
        signal,
      });
      if (!response.ok) throw unreachableError(response);
      return objectRecord(JSON.parse(await readAtsBody(response)));
    });
    const rows = Array.isArray(result.requisitionList) ? result.requisitionList : [];
    if (rows.length === 0) {
      reachedEnd = true;
      break;
    }
    postings.push(...rows);
    const total = Number(objectRecord(result.pagingData).totalCount);
    if (total > 0 && postings.length >= total) {
      reachedEnd = true;
      break;
    }
  }
  if (!reachedEnd) throw new Error('taleo: listing reached the 200-page ceiling before completion');

  const records: unknown[] = new Array(postings.length);
  let cursor = 0;
  let partial = false;
  const detailWorker = async () => {
    while (cursor < postings.length) {
      const index = cursor++;
      const posting = objectRecord(postings[index]);
      const id = gupyText(posting.contestNo);
      const columns = Array.isArray(posting.column) ? posting.column.map((value) => gupyText(value)) : [];
      const title = columns[0] ?? '';
      const locationParts: string[] = [];
      if (Array.isArray(posting.locationsColumns)) {
        for (const rawIndex of posting.locationsColumns) {
          const columnIndex = Number(rawIndex);
          if (!Number.isInteger(columnIndex) || columnIndex < 0 || columnIndex >= columns.length) continue;
          const cell = columns[columnIndex] ?? '';
          try {
            const values: unknown = JSON.parse(cell);
            if (Array.isArray(values)) locationParts.push(...values.map(gupyText).filter(Boolean));
            else if (cell) locationParts.push(cell);
          } catch {
            if (cell) locationParts.push(cell);
          }
        }
      }
      const location = [...new Set(locationParts)].join(', ');
      const postedAt = columns.find((value) => !Number.isNaN(Date.parse(value)) && /[a-z]{3}\s+\d{1,2},\s+\d{4}/i.test(value));
      const detailUrl = 'https://' + host + '/careersection/' + encodeURIComponent(section) + '/jobdetail.ftl?job=' + encodeURIComponent(id) + '&lang=en';
      const known = id ? deps.getKnownVacancy?.(source.id + ':' + id) : undefined;
      const knownDescription =
        known?.fullDescription ||
        (known?.description && known.description !== known.title ? known.description : '');
      if (!id || !title) {
        partial = true;
        continue;
      }
      if (known && knownDescription) {
        records[index] = {
          externalId: id,
          title: known.title || title,
          location: known.location || location,
          description: known.description,
          url: detailUrl,
          publishedAt: known.publishedAt || postedAt,
        };
        continue;
      }
      try {
        const response = await withRequestTimeout(LARGE_BOARD_TIMEOUT_MS, async (signal) => {
          const detail = await fetch(detailUrl, {
            headers: {
              ...FETCH_HEADERS,
              Accept: 'text/html,application/xhtml+xml',
              ...(bootstrap.cookie ? { Cookie: bootstrap.cookie } : {}),
            },
            signal,
          });
          if (!detail.ok) throw unreachableError(detail);
          return detail.text();
        });
        const description = taleoDescriptionFromHtml(response);
        if (!description) partial = true;
        records[index] = {
          externalId: id,
          title,
          location,
          description: description || title,
          url: detailUrl,
          publishedAt: postedAt,
        };
      } catch {
        partial = true;
        records[index] = {
          externalId: id,
          title,
          location,
          description: title,
          url: detailUrl,
          publishedAt: postedAt,
        };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(2, postings.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, records.filter(Boolean), {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: sectionUrl,
  });
  return partial ? { vacancies, partial: true } : vacancies;
}

async function fetchPaycorBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[0-9a-f]{32}$/i.test(board)) throw new Error('paycor: board must be a 32-character clientId');
  const listingUrl = 'https://recruitingbypaycor.com/career/CareerHome.action?clientId=' + encodeURIComponent(board);
  const listing = await fetchAtsHtmlPage(source.targetUrl || listingUrl, deps);
  const links = paycorPostingLinks(listing, board);
  let partial = links.length === 0 && /JobIntroduction\.action/i.test(listing);

  const records: unknown[] = new Array(links.length);
  let cursor = 0;
  const detailWorker = async () => {
    while (cursor < links.length) {
      const index = cursor++;
      const link = links[index]!;
      const known = deps.getKnownVacancy?.(source.id + ':' + link.id);
      const knownDescription =
        known?.fullDescription ||
        (known?.description && known.description !== known.title ? known.description : '');
      if (known && knownDescription) {
        records[index] = {
          externalId: link.id,
          title: known.title,
          location: known.location,
          description: known.description,
          url: link.url,
          publishedAt: known.publishedAt,
        };
        continue;
      }
      try {
        const html = await fetchAtsHtmlPage(link.url, deps);
        const title = paycorFieldValue(html, 'gnewtonJobPosition');
        const location = paycorFieldValue(html, 'gnewtonJobLocationInfo');
        const description = paycorElementInner(html, 'gnewtonJobDescriptionText');
        if (!title || !description) partial = true;
        if (!title) continue;
        records[index] = {
          externalId: link.id,
          title,
          location,
          description: description || title,
          url: link.url,
        };
      } catch {
        partial = true;
        if (known?.title) {
          records[index] = {
            externalId: link.id,
            title: known.title,
            location: known.location,
            description: known.description,
            url: link.url,
            publishedAt: known.publishedAt,
          };
        }
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(2, links.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, records.filter(Boolean), {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: listingUrl,
  });
  return partial ? { vacancies, partial: true } : vacancies;
}

async function fetchGustoBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  let boardSlug = board;
  try {
    const sourceUrl = new URL(source.targetUrl);
    const match = /^\/boards\/([^/]+)\/?$/i.exec(sourceUrl.pathname);
    if (match?.[1]) boardSlug = decodeURIComponent(match[1]);
  } catch {
    // Use the source ID's stable board identity below.
  }
  const uuid = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(boardSlug)?.[1];
  if (!uuid || !/^[a-z0-9-]+-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(boardSlug)) {
    throw new Error('gusto: board must include its company slug and UUID');
  }

  const baseUrl = 'https://jobs.gusto.com/boards/' + encodeURIComponent(boardSlug);
  const listings = new Map<string, { id: string; url: string; title: string; location: string; employmentType: string }>();
  let complete = false;
  for (let page = 1; page <= 40; page += 1) {
    const pageUrl = new URL(baseUrl);
    pageUrl.searchParams.set('page', String(page));
    const html = await fetchAtsHtmlPage(pageUrl.toString(), deps);
    const cards = gustoListingCards(html, pageUrl);
    if (cards.length === 0) {
      if (!/no open positions currently/i.test(html)) {
        throw new Error('gusto: listing returned no posting links without its empty-state message');
      }
      complete = true;
      break;
    }
    for (const card of cards) if (!listings.has(card.id)) listings.set(card.id, card);
  }
  if (!complete) throw new Error('gusto: listing reached the 40-page safety ceiling without an empty page');

  const cards = [...listings.values()];
  const records: unknown[] = new Array(cards.length);
  let cursor = 0;
  let partial = false;
  const detailWorker = async () => {
    while (cursor < cards.length) {
      const index = cursor++;
      const card = cards[index]!;
      const known = deps.getKnownVacancy?.(source.id + ':' + card.id);
      const knownDescription =
        known?.fullDescription ||
        (known?.description && known.description !== known.title ? known.description : '');
      const record = {
        externalId: card.id,
        title: card.title || known?.title || '',
        location: card.location || known?.location || '',
        employmentType: card.employmentType || known?.employmentType || '',
        url: card.url,
        publishedAt: known?.publishedAt,
      };
      if (!record.title) {
        partial = true;
        continue;
      }
      if (knownDescription) {
        records[index] = { ...record, description: knownDescription };
        continue;
      }
      try {
        const html = await fetchAtsHtmlPage(card.url, deps);
        const description = gustoDescription(html);
        if (!description) partial = true;
        records[index] = { ...record, description: description || record.title };
      } catch {
        partial = true;
        if (record.title) records[index] = { ...record, description: record.title };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(2, cards.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, records.filter(Boolean), {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: baseUrl,
  });
  return partial ? { vacancies, partial: true } : vacancies;
}

async function fetchFactorialBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9.-]+\.factorial(?:hr)?\.[a-z.]+$/i.test(board)) {
    throw new Error('factorial: board must be a public careers host');
  }
  const base = new URL(source.targetUrl);
  const html = await fetchAtsHtmlPage(source.targetUrl, deps);
  const links = new Map<string, string>();
  for (const match of html.matchAll(/href\s*=\s*["']([^"']+)["']/gi)) {
    try {
      const url = new URL(decodeZohoHtml(match[1] ?? ''), base);
      if (url.protocol !== 'https:' || url.hostname.toLowerCase() !== base.hostname.toLowerCase()) continue;
      if (!url.pathname.includes('/job_posting/')) continue;
      const id = /-([0-9]+)\/?$/.exec(url.pathname)?.[1];
      if (id && !links.has(id)) links.set(id, url.toString());
    } catch {
      continue;
    }
  }

  const items = [...links.entries()];
  const records: unknown[] = new Array(items.length);
  let cursor = 0;
  let partial = false;
  const detailWorker = async () => {
    while (cursor < items.length) {
      const index = cursor++;
      const [id, url] = items[index]!;
      const known = deps.getKnownVacancy?.(source.id + ':' + id);
      const knownDescription =
        known?.fullDescription ||
        (known?.description && known.description !== known.title ? known.description : '');
      if (known && knownDescription) {
        records[index] = {
          externalId: id,
          title: known.title,
          description: known.description,
          location: known.location,
          url,
        };
        continue;
      }
      try {
        const detail = await fetchAtsHtmlPage(url, deps);
        const titleHtml = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(detail)?.[1] ?? '';
        const title = decodeZohoHtml(titleHtml.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
        const description = factorialDescription(detail);
        if (!title || !description) partial = true;
        records[index] = {
          externalId: id,
          title: title || known?.title || 'Open position',
          description: description || known?.description || title || 'Open position',
          location: known?.location,
          url,
        };
      } catch {
        partial = true;
        if (known?.title) {
          records[index] = {
            externalId: id,
            title: known.title,
            description: known.description,
            location: known.location,
            url,
          };
        }
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(2, items.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, records.filter(Boolean), {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: source.targetUrl,
  });
  return partial ? { vacancies, partial: true } : vacancies;
}

async function fetchZohoBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9.-]+\.zohorecruit\.(?:com|eu)$/i.test(board)) {
    throw new Error('zohorecruit: board must be a public careers host');
  }
  const baseUrl = `https://${board}`;
  const listingUrl = `${baseUrl}/jobs/Careers`;
  const html = await fetchAtsHtmlPage(source.targetUrl || listingUrl, deps);
  const input = /<input\b(?=[^>]*\bid=["']jobs["'])[^>]*>/i.exec(html)?.[0];
  const raw = input ? /\bvalue=["']([^"']*)["']/i.exec(input)?.[1] : undefined;
  if (!raw) throw new Error('zohorecruit: public #jobs listing data was not found');

  let openings: unknown;
  try {
    openings = JSON.parse(decodeZohoHtml(raw));
  } catch {
    throw new Error('zohorecruit: #jobs listing JSON was unreadable');
  }
  if (!Array.isArray(openings)) throw new Error('zohorecruit: #jobs payload was not a list');

  const records: unknown[] = new Array(openings.length);
  let cursor = 0;
  let detailFailed = false;
  const detailWorker = async () => {
    while (cursor < openings.length) {
      const index = cursor++;
      const opening = objectRecord(openings[index]);
      const id = gupyText(opening.id);
      const title = gupyText(opening.Posting_Title);
      const url = `${baseUrl}/jobs/Careers/${encodeURIComponent(id)}`;
      const known = id ? deps.getKnownVacancy?.(`${source.id}:${id}`) : undefined;
      const knownDescription =
        known?.fullDescription ||
        (known?.description && known.description !== known.title ? known.description : '');
      const record = {
        id,
        Posting_Title: title,
        City: gupyText(opening.City),
        Country: gupyText(opening.Country),
        Remote_Job: opening.Remote_Job === true,
        Publish: opening.Publish === true,
        url,
        postedAt: known?.publishedAt,
      };
      if (!id || !title || opening.Publish !== true) {
        if (opening.Publish === true) detailFailed = true;
        continue;
      }
      if (knownDescription) {
        records[index] = {
          ...record,
          description: knownDescription,
          postedAt: known?.publishedAt,
        };
        continue;
      }
      try {
        const detail = await fetchAtsHtmlPage(url, deps);
        const description = /\\x22Job_Description\\x22:\\x22([\s\S]*?)\\x22,\\x22[A-Za-z_]/.exec(detail)?.[1];
        const postedAt = /\\x22Date_Opened\\x22:\\x22([0-9-]+)\\x22/.exec(detail)?.[1];
        if (!description) {
          detailFailed = true;
          records[index] = { ...record, description: title, postedAt };
          continue;
        }
        records[index] = { ...record, description: decodeZohoScript(description), postedAt };
      } catch {
        detailFailed = true;
        records[index] = { ...record, description: title };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(2, openings.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, records.filter(Boolean), {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: listingUrl,
  });
  return detailFailed ? { vacancies, partial: true } : vacancies;
}

async function fetchDayforceBoard(
  source: VacancySourceConfig,
  board: string,
): Promise<UnifiedVacancy[] | SourceReading> {
  const [tenant, site, boardCulture, ...extra] = board.split('/');
  if (!tenant || !site || extra.length > 0) throw new Error('dayforce: board must be tenant/site');
  let culture = boardCulture || 'en-US';
  try {
    culture = new URL(source.targetUrl).searchParams.get('culture') || culture;
  } catch {
    // The parsed source ID still carries the default culture.
  }

  const bootstrap = await withRequestTimeout(JSON_SOURCE_TIMEOUT_MS, async (signal) => {
    const response = await fetch('https://jobs.dayforcehcm.com/api/auth/csrf', {
      headers: { ...FETCH_HEADERS, Accept: 'application/json' },
      signal,
    });
    if (!response.ok) throw unreachableError(response);
    const cookieHeaders = response.headers as Headers & { getSetCookie?: () => string[] };
    const cookie = (cookieHeaders.getSetCookie?.() ?? [response.headers.get('set-cookie') ?? ''])
      .map((value) => value.split(';', 1)[0] ?? '')
      .filter(Boolean)
      .join('; ');
    return { payload: objectRecord(JSON.parse(await readAtsBody(response))), cookie };
  });
  const token = gupyText(bootstrap.payload.csrfToken);
  if (!token) throw new Error('dayforce: csrf bootstrap returned no token');

  const endpoint = `https://jobs.dayforcehcm.com/api/geo/${encodeURIComponent(tenant)}/jobposting/search`;
  const postings: unknown[] = [];
  let total = Number.POSITIVE_INFINITY;
  let observedAt = new Date().toISOString();
  let partial = false;

  for (let page = 0; page < 200 && postings.length < total; page += 1) {
    const paginationStart = page * 25;
    try {
      const result = await withRequestTimeout(JSON_SOURCE_TIMEOUT_MS, async (signal) => {
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: {
            ...FETCH_HEADERS,
            Accept: 'application/json',
            'Content-Type': 'application/json',
            'X-CSRF-TOKEN': token,
            ...(bootstrap.cookie ? { Cookie: bootstrap.cookie } : {}),
          },
          body: JSON.stringify({
            clientNamespace: tenant,
            jobBoardCode: site,
            cultureCode: culture,
            paginationStart,
          }),
          signal,
        });
        if (!response.ok) throw unreachableError(response);
        return objectRecord(JSON.parse(await readAtsBody(response)));
      });
      observedAt = new Date().toISOString();
      const rows = Array.isArray(result.jobPostings) ? result.jobPostings : [];
      postings.push(...rows);
      const reportedTotal = Number(result.maxCount);
      total = Number.isFinite(reportedTotal) ? reportedTotal : postings.length;
      if (rows.length === 0 || postings.length >= total) break;
    } catch (error: unknown) {
      if (page === 0) throw error;
      partial = true;
      break;
    }
  }

  if (postings.length < total) partial = true;
  const vacancies = normalizeJsonSource(
    source.id,
    postings.map((item) => ({ ...objectRecord(item), cultureCode: culture })),
    { observedAt, sourceName: source.name, sourceUrl: source.targetUrl },
  );
  return partial ? { vacancies, partial: true } : vacancies;
}

async function fetchComeetBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[]> {
  const [companySlug, companyId, ...extra] = board.split('/');
  if (!companySlug || !companyId || extra.length > 0) {
    throw new Error('comeet: board must be company-slug/company-id');
  }
  const pageUrl = `https://www.comeet.com/jobs/${board}`;
  const html = await fetchAtsHtmlPage(source.targetUrl || pageUrl, deps);
  const token = /"token"\\s*:\\s*"([A-Za-z0-9]{20,})"/.exec(html)?.[1];
  if (!token) throw new Error('comeet: public careers token was not found');

  const endpoint = `https://www.comeet.co/careers-api/2.0/company/${encodeURIComponent(companyId)}/positions?token=${encodeURIComponent(token)}&details=true`;
  const result = await fetchJsonPayload({ url: endpoint }, deps.fetchWithStealth);
  return normalizeJsonSource(source.id, result.payload, {
    observedAt: result.observedAt,
    sourceName: source.name,
    sourceUrl: endpoint,
  });
}

async function fetchFreehireAtsFamily(
  source: VacancySourceConfig,
  provider: AtsBoardEntry['provider'],
  board: string,
  getKnownVacancy?: MultiSourceFetcherDeps['getKnownVacancy'],
): Promise<SourceReading> {
  const adapter = atsBoardFeed({ provider, board, company: source.name, jobs: 0, publicUrl: source.publicUrl });
  const listing = await adapter.list(
    createFeedClient(),
    { observedAt: new Date().toISOString(), sourceName: source.name },
    source.id,
    getKnownVacancy,
  );
  return { vacancies: [...listing.vacancies], partial: listing.partial };
}

async function fetchJsonApi(
  source: VacancySourceConfig,
  options: { query?: string } | undefined,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  const url = withQuery(source, options?.query);
  const board = parseAtsBoardSourceId(source.id);
  if (board && (await directoryHostIsPrivate(board.board, source.targetUrl)))
    throw new Error('vacancy_source_host_not_public');
  if (board?.provider === 'gem') return fetchGemBoard(source, board.board);
  if (board?.provider === 'rippling') return fetchRipplingBoard(source, board.board);
  if (board?.provider === 'mokahr') return fetchMokaHRBoard(source, board.board);
  if (board?.provider === 'avature') return fetchAvatureBoard(source, board.board);
  if (board?.provider === 'cornerstone') return fetchCornerstoneBoard(source, board.board, deps);
  if (board?.provider === 'geekhunter') return fetchGeekhunterBoard(source, board.board, deps);
  if (board?.provider === 'mindsight') return fetchMindsightBoard(source, board.board, deps);
  if (board?.provider === 'speedrun') return fetchSpeedrunBoard(source, board.board);
  if (board?.provider === 'seamlesshiring') return fetchSeamlessHiringBoard(source, board.board);
  if (board?.provider === 'recruiter_co_kr') return fetchRecruiterCoKrBoard(source, board.board);
  if (board?.provider === 'workablemarketplace') return fetchWorkableMarketplaceBoard(source, board.board);
  if (board?.provider === 'paradox') return fetchParadoxBoard(source, board.board, deps);
  if (board?.provider === 'neogov') return fetchNeogovBoard(source, board.board, deps);
  if (board?.provider === 'onlyfy') return fetchAtsHtmlBoard(source, 'onlyfy', board.board, deps);
  if (board?.provider === 'talentclue') return fetchTalentclueBoard(source, board.board, deps);
  if (board?.provider === 'talentstorm') return fetchTalentstormBoard(source, board.board);
  if (board?.provider === 'vention') return fetchVentionBoard(source, board.board);
  if (board?.provider === 'earcu') return fetchTextAtsBoard(source, source.targetUrl, 'application/rss+xml, application/xml, text/xml');
  if (board?.provider === 'hroffice') return fetchHrofficeBoard(source, board.board, deps);
  if (board?.provider === 'friendwork') return fetchFriendworkBoard(source, board.board);
  if (board?.provider === 'hurma') return fetchHurmaBoard(source, board.board, deps);
  if (board?.provider === 'kenjo') return fetchKenjoBoard(source, board.board, deps);
  if (board?.provider === 'polymer') return fetchPolymerBoard(source, board.board, deps);
  if (board?.provider === 'recruitify') return fetchRecruitifyBoard(source, board.board, deps);
  if (board?.provider === 'werecruit') return fetchWerecruitBoard(source, board.board, deps);
  if (board?.provider === 'senior') return fetchSeniorBoard(source, board.board, deps);
  if (board?.provider === 'loxo') return fetchLoxoBoard(source, board.board, deps);
  if (board?.provider === 'hcshiring') return fetchHcshiringBoard(source, board.board, deps);
  if (board?.provider === 'meincheckin') return fetchMeincheckinBoard(source, board.board, deps);
  if (board?.provider === 'umantis') return fetchUmantisBoard(source, board.board, deps);
  if (board?.provider === 'cvwarehouse') return fetchCvwarehouseBoard(source, board.board, deps);
  if (board?.provider === 'potok') return fetchPotokBoard(source, board.board, deps);
  if (board?.provider === 'idealtraits') return fetchIdealtraitsBoard(source, board.board, deps);
  if (board?.provider === 'recrutei') return fetchRecruteiBoard(source, board.board, deps);
  if (board?.provider === 'epreselec') return fetchEpreselecBoard(source, board.board, deps);
  if (board?.provider === 'njoyn') return fetchNjoynBoard(source, board.board, deps);
  if (board?.provider === 'trinethire') return fetchTrinethireBoard(source, board.board, deps);
  if (board?.provider === 'brassring') return fetchBrassringBoard(source, board.board, deps);
  if (board?.provider === 'erecruiter') return fetchERecruiterBoard(source, board.board, deps);
  if (board?.provider === 'spark') return fetchSparkBoard(source, board.board);
  if (board?.provider === 'higherme') return fetchHighermeBoard(source, board.board, deps);
  if (board?.provider === 'velorahr') return fetchVelorahrBoard(source, board.board, deps);
  if (board?.provider === 'compleo' || board?.provider === 'epam' || board?.provider === 'wpyoast') {
    return fetchSitemapJsonLdBoard(source, board.board);
  }
  if (board?.provider === 'talenthr') return fetchTalentHrBoard(source, board.board, deps);
  if (board?.provider === 'luxoft') return fetchAtsHtmlBoard(source, 'luxoft', board.board, deps);
  if (board?.provider === 'careerspage') return fetchAtsHtmlBoard(source, 'careerspage', board.board, deps);
  if (board?.provider === 'hrmanager') return fetchHrmanagerBoard(source, board.board);
  if (board?.provider === 'briefhq') return fetchBriefhqBoard(source, board.board, deps);
  if (board?.provider === 'hiringroom') return fetchHiringroomBoard(source, board.board, deps);
  if (board?.provider === 'harri') return fetchHarriBoard(source, board.board, deps);
  if (board?.provider === 'pyjamahr') return fetchPyjamahrBoard(source, board.board, deps);
  if (board?.provider === 'livehire') return fetchLivehireBoard(source, board.board, deps);
  if (board?.provider === 'hirehive') return fetchHirehiveBoard(source, board.board);
  if (board?.provider === 'jobspage') return fetchJobspageBoard(source, board.board, deps);
  if (board?.provider === 'cleverstaff') return fetchCleverstaffBoard(source, board.board);
  if (board?.provider === 'gr8people') return fetchGr8PeopleBoard(source, board.board, deps);
  if (board?.provider === 'darwinbox') return fetchDarwinboxBoard(source, board.board, deps);
  if (board?.provider === 'greythr') return fetchGreytHrBoard(source, board.board);
  if (board?.provider === 'ashbygraphql') return fetchAshbyGraphqlBoard(source, board.board);
  if (board?.provider === 'viterbit') return fetchAtsHtmlBoard(source, 'viterbit', board.board, deps);
  if (board?.provider === 'taleobe') return fetchTaleobeBoard(source, board.board);
  if (board?.provider === 'easycruit') return fetchEasycruitBoard(source, board.board);
  if (board?.provider === 'bullhorn') return fetchBullhornBoard(source, board.board);
  if (board?.provider === 'dover') return fetchDoverBoard(source, board.board);
  if (board?.provider === 'concludis') return fetchConcludisBoard(source, board.board, deps);
  if (board?.provider === 'clinch') return fetchClinchBoard(source, board.board, deps);
  if (board?.provider === 'enlizt') return fetchAtsHtmlBoard(source, 'enlizt', board.board, deps);
  if (board?.provider === 'catchtalents') return fetchCatchTalentsBoard(source, board.board);
  if (board?.provider === 'opencats') return fetchOpenCatsBoard(source, board.board, deps);
  if (board?.provider === 'eploy') return fetchEployBoard(source, board.board, deps);
  if (board?.provider === 'beesite') return fetchBeesiteBoard(source, board.board, deps);
  if (board?.provider === 'catsone') return fetchAtsHtmlBoard(source, 'catsone', board.board, deps);
  if (board?.provider === 'odoo') return fetchAtsHtmlBoard(source, 'odoo', board.board, deps);
  if (board?.provider === 'talentbrew') return fetchTalentBrewBoard(source, board.board, deps);
  if (board?.provider === 'likeit') return fetchLikeitBoard(source, board.board);
  if (board?.provider === 'talentlyft') return fetchTalentLyftBoard(source, board.board);
  if (board?.provider === 'emply') return fetchEmplyBoard(source, board.board);
  if (board?.provider === 'employmenthero') return fetchEmploymentHeroBoard(source, board.board);
  if (board?.provider === 'firefish') return fetchFirefishBoard(source, board.board);
  if (board?.provider === 'appone') return fetchApponeBoard(source, board.board);
  if (board?.provider === 'quickin') return fetchQuickinBoard(source, board.board);
  if (board?.provider === 'homerun') return fetchHomerunBoard(source, board.board);
  if (board?.provider === 'peopleforce') return fetchPeopleforceBoard(source, board.board, deps);
  if (board?.provider === 'pandape' || board?.provider === 'pandapelatam') {
    return fetchPandapeBoard(source, board.provider, board.board, deps);
  }
  if (board?.provider === 'jobappnetwork') return fetchJobAppNetworkBoard(source, board.board, deps);
  if (board?.provider === 'jibe') return fetchJibeBoard(source, board.board, deps);
  if (board?.provider === 'keka') return fetchKekaBoard(source, board.board);
  if (board?.provider === 'applitrack') return fetchApplitrackBoard(source, board.board, deps);
  if (board?.provider === 'softgarden') return fetchSoftgardenBoard(source, board.board, deps);
  if (board?.provider === 'workstream') return fetchWorkstreamBoard(source, board.board, deps);
  if (board?.provider === 'hrmdirect') return fetchHrmdirectBoard(source, board.board, deps);
  if (board?.provider === 'phenom') return fetchPhenomBoard(source, board.board, deps);
  if (board?.provider === 'taleo') return fetchTaleoBoard(source, board.board, deps);
  if (board?.provider === 'recruiterflow') return fetchRecruiterflowBoard(source, board.board, deps);
  if (board?.provider === 'gethired') return fetchGetHiredBoard(source, board.board);
  if (board?.provider === 'bizneo') return fetchBizneoBoard(source, board.board, deps);
  if (board?.provider === 'traffit') return fetchTraffitBoard(source, board.board, deps);
  if (board?.provider === 'coveto') return fetchCovetoBoard(source, board.board, deps);
  if (board?.provider === 'eightfold') return fetchEightfoldBoard(source, board.board, deps);
  if (board?.provider === 'feishujobs') return fetchFeishujobsBoard(source, board.board, deps);
  if (board?.provider === 'digitalrecruiters') return fetchDigitalRecruitersBoard(source, board.board, deps);
  if (board?.provider === 'herp') return fetchHerpBoard(source, board.board);
  if (board?.provider === 'helixjobs') return fetchHelixjobsBoard(source, board.board, deps);
  if (board?.provider === 'rexx') return fetchRexxBoard(source, board.board, deps);
  if (board?.provider === 'applicantstack') return fetchApplicantStackBoard(source, board.board, deps);
  if (board?.provider === 'talentsoft') return fetchTalentsoftBoard(source, board.board, deps);
  if (board?.provider === 'tenstreet') return fetchTenstreetBoard(source, board.board, deps);
  if (board?.provider === 'hibob') return fetchHibobBoard(source, board.board, deps);
  if (board?.provider === 'inhire') return fetchInhireBoard(source, board.board, deps);
  if (board?.provider === 'paycor') return fetchPaycorBoard(source, board.board, deps);
  if (board?.provider === 'gusto') return fetchGustoBoard(source, board.board, deps);
  if (board?.provider === 'factorial') return fetchFactorialBoard(source, board.board, deps);
  if (
    board?.provider === 'careerplug' ||
    board?.provider === 'gohire' ||
    board?.provider === 'hiringthing' ||
    board?.provider === 'jazzhr' ||
    board?.provider === 'betterteam' ||
    board?.provider === 'hrmos' ||
    board?.provider === 'freshteam'
  ) {
    return fetchAtsHtmlBoard(source, board.provider, board.board, deps);
  }
  if (
    board?.provider === 'icims' ||
    board?.provider === 'jobvite' ||
    board?.provider === 'oracle' ||
    board?.provider === 'successfactors' ||
    board?.provider === 'radancy' ||
    board?.provider === 'deel' ||
    board?.provider === 'hirebridge' ||
    board?.provider === 'hireclick' ||
    board?.provider === 'oorwin' ||
    board?.provider === 'humanbit' ||
    board?.provider === 'scalis' ||
    board?.provider === 'northstone' ||
    board?.provider === 'rapyd' ||
    board?.provider === 'selfrecruit' ||
    board?.provider === 'hrsmart' ||
    board?.provider === 'ismartrecruit' ||
    board?.provider === 'huntflow' ||
    board?.provider === 'intervieweb' ||
    board?.provider === 'inploi' ||
    board?.provider === 'prospective' ||
    board?.provider === 'peoplesoft' ||
    board?.provider === 'recruitingsolutions' ||
    board?.provider === 'talentadore' ||
    board?.provider === 'vouch' ||
    board?.provider === 'talentglade' ||
    board?.provider === 'itechart' ||
    board?.provider === 'apploi'
  ) {
    return fetchFreehireAtsFamily(source, board.provider, board.board, deps.getKnownVacancy);
  }
  if (board?.provider === 'dvinci') return fetchDvinciBoard(source, board.board, deps);
  if (board?.provider === 'dayforce') return fetchDayforceBoard(source, board.board);
  if (board?.provider === 'comeet') return fetchComeetBoard(source, board.board, deps);
  if (board?.provider === 'zohorecruit') return fetchZohoBoard(source, board.board, deps);
  if (board?.provider === 'adpmyjobs') return fetchAdpMyJobs(source, board.board, deps);
  if (board?.provider === 'adp') return fetchAdpBoard(source, board.board, deps.getKnownVacancy ?? (() => undefined));
  if (board?.provider === 'ukg') return fetchUkgBoard(source, board.board, deps.getKnownVacancy ?? (() => undefined), deps);
  if (board?.provider === 'ukgready') return fetchUkgReadyBoard(source, board.board, deps.getKnownVacancy);
  if (board?.provider === 'pageup') return fetchPageupBoard(source, board.board, deps);
  if (board?.provider === 'manatal') return fetchManatalBoard(source, board.board);
  if (board?.provider === 'gupy') return fetchGupyBoard(source, board.board, deps.getKnownVacancy);
  if (board?.provider === 'solides') return fetchSolidesBoard(source, board.board);
  if (board?.provider === 'bamboohr') {
    const payload = await fetchBamboohrBoard(board.board);
    return normalizeJsonSource(source.id, payload, {
      observedAt: new Date().toISOString(),
      sourceName: source.name,
    });
  }
  if (board?.provider === 'trakstar') return fetchTextAtsBoard(source, url, 'application/rss+xml, application/xml, text/xml');
  const textProvider = board?.provider;
  if (textProvider === 'personio' || textProvider === 'teamtailor') {
    return fetchTextAtsBoard(source, url, 'application/xml, text/xml');
  }
  if (textProvider === 'paylocity') return fetchTextAtsBoard(source, url, 'text/html');
  return readJsonPage(source, { url });
}

async function fetchGeekhunterBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(board)) throw new Error('geekhunter: invalid board slug');
  const listUrl = `https://www.geekhunter.com/pt/${encodeURIComponent(board)}/jobs`;
  if (source.targetUrl !== listUrl) throw new Error('geekhunter: unexpected listing URL');
  const listingHtml = await fetchAtsHtmlPage(listUrl, deps);
  const itemList = /<script\b(?=[^>]*\bid=["']itemList["'])[^>]*>([\s\S]*?)<\/script>/i.exec(listingHtml)?.[1];
  if (!itemList) throw new Error('geekhunter: ItemList missing from listing');
  let listing: Record<string, unknown>;
  try {
    listing = objectRecord(JSON.parse(itemList));
  } catch {
    throw new Error('geekhunter: invalid ItemList JSON');
  }
  const elements = Array.isArray(listing.itemListElement) ? listing.itemListElement : [];
  const links = new Map<string, string>();
  for (const item of elements) {
    const rawUrl = gupyText(objectRecord(item).url);
    if (!rawUrl) continue;
    try {
      const url = new URL(rawUrl, listUrl);
      const prefix = `/pt/${encodeURIComponent(board)}/jobs/`;
      if (url.protocol !== 'https:' || url.hostname !== 'www.geekhunter.com' || !url.pathname.startsWith(prefix)) continue;
      const id = url.pathname.slice(prefix.length).split('/')[0] ?? '';
      if (id) links.set(id, url.toString());
    } catch {
      continue;
    }
  }

  const records: unknown[] = new Array(links.size);
  const items = [...links.entries()];
  let cursor = 0;
  let detailFailed = false;
  const detailWorker = async () => {
    while (cursor < items.length) {
      const index = cursor++;
      const [id, url] = items[index]!;
      try {
        const html = await fetchAtsHtmlPage(url, deps);
        const posting = readJsonLdPostings(html)[0];
        if (!posting?.title) {
          detailFailed = true;
          continue;
        }
        records[index] = {
          externalId: id,
          url,
          title: posting.title,
          company: posting.company || source.name,
          location: posting.location || undefined,
          remote: posting.remote || !posting.location,
          description: posting.description || posting.title,
          datePosted: posting.datePosted || undefined,
        };
      } catch {
        detailFailed = true;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(2, items.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, records.filter(Boolean), {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: listUrl,
  });
  return detailFailed ? { vacancies, partial: true } : vacancies;
}

function mindsightNextData(html: string): Record<string, unknown> | null {
  const match = /<script\b(?=[^>]*\bid=["']__NEXT_DATA__["'])[^>]*>([\s\S]*?)<\/script>/i.exec(html);
  if (!match?.[1]) return null;
  try {
    return objectRecord(JSON.parse(match[1]));
  } catch {
    return null;
  }
}

async function fetchMindsightBoard(
  source: VacancySourceConfig,
  board: string,
  deps: MultiSourceFetcherDeps,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(board)) throw new Error('mindsight: invalid board slug');
  const listUrl = `https://oportunidades.mindsight.com.br/${encodeURIComponent(board)}`;
  if (source.targetUrl !== listUrl) throw new Error('mindsight: unexpected listing URL');
  const listingHtml = await fetchAtsHtmlPage(listUrl, deps);
  const listingData = mindsightNextData(listingHtml);
  if (!listingData) throw new Error('mindsight: __NEXT_DATA__ missing or invalid');
  const listingProps = objectRecord(objectRecord(objectRecord(listingData.props).pageProps));
  if (!Array.isArray(listingProps.publicJobPostings)) throw new Error('mindsight: posting list missing');
  const postings = listingProps.publicJobPostings as unknown[];
  const records: unknown[] = new Array(postings.length);
  let cursor = 0;
  let detailFailed = false;
  const detailWorker = async () => {
    while (cursor < postings.length) {
      const index = cursor++;
      const posting = objectRecord(postings[index]);
      const id = gupyText(posting.id);
      const title = gupyText(posting.name);
      if (!id || !title) continue;
      const status = gupyText(posting.status);
      if (status && status !== 'IN_PROGRESS') continue;
      const url = `https://oportunidades.mindsight.com.br/${encodeURIComponent(board)}/${encodeURIComponent(id)}`;
      let description = '';
      try {
        const detailHtml = await fetchAtsHtmlPage(url, deps);
        const detailData = mindsightNextData(detailHtml);
        const detailProps = objectRecord(objectRecord(objectRecord(objectRecord(detailData?.props).pageProps).jobPosting));
        description = gupyText(detailProps.description);
        if (!description) detailFailed = true;
      } catch {
        detailFailed = true;
      }
      const workModel = gupyText(posting.work_model).toUpperCase();
      const workMode = workModel === 'REMOTE' ? 'remote' : workModel === 'HYBRID' ? 'hybrid' : workModel === 'IN_PERSON' ? 'onsite' : undefined;
      records[index] = {
        externalId: id,
        url,
        title,
        company: source.name,
        location: [gupyText(posting.city), gupyText(posting.state), gupyText(posting.country)].filter(Boolean).join(', ') || undefined,
        remote: workMode === 'remote',
        workMode,
        description: description || title,
        publishedAt: gupyText(posting.external_publication_start_at) || gupyText(posting.created_at) || undefined,
      };
    }
  };
  await Promise.all(Array.from({ length: Math.min(2, postings.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, records.filter(Boolean), {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
    sourceUrl: listUrl,
  });
  return detailFailed ? { vacancies, partial: true } : vacancies;
}

async function fetchSpeedrunBoard(
  source: VacancySourceConfig,
  board: string,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(board)) throw new Error('speedrun: invalid company slug');
  const sourceTag = 'openqareer';
  const listUrl = `https://speedrun-talent-network.com/api/v1/companies/${encodeURIComponent(board)}?source=${sourceTag}`;
  if (source.targetUrl !== listUrl) throw new Error('speedrun: unexpected company API URL');
  const listing = await fetchJsonPayload({ url: listUrl });
  const company = objectRecord(objectRecord(listing.payload).company);
  const jobs = Array.isArray(company.jobs) ? company.jobs : [];
  const records: unknown[] = new Array(jobs.length);
  let cursor = 0;
  let detailFailed = false;
  const detailWorker = async () => {
    while (cursor < jobs.length) {
      const index = cursor++;
      const id = gupyText(objectRecord(jobs[index]).id);
      if (!id) {
        detailFailed = true;
        continue;
      }
      try {
        const detailUrl = `https://speedrun-talent-network.com/api/v1/jobs/${encodeURIComponent(id)}?source=${sourceTag}`;
        const result = await fetchJsonPayload({ url: detailUrl });
        const job = objectRecord(objectRecord(result.payload).job);
        const title = gupyText(job.title);
        if (!title || gupyText(job.status).toLowerCase() === 'closed') continue;
        const apply = objectRecord(job.apply);
        const workplace = gupyText(job.workplace_type).toUpperCase();
        const workMode = workplace === 'REMOTE' ? 'remote' : workplace === 'HYBRID' ? 'hybrid' : workplace === 'ONSITE' || workplace === 'ON_SITE' ? 'onsite' : undefined;
        const employment = gupyText(job.employment_type);
        const employmentType = employment === 'FullTime' ? 'full_time' : employment === 'PartTime' ? 'part_time' : employment === 'Contract' || employment === 'Temporary' ? 'contract' : employment === 'Intern' || employment === 'Internship' ? 'internship' : undefined;
        records[index] = {
          externalId: id,
          url: gupyText(apply.url) || gupyText(job.url),
          title,
          company: source.name,
          location: gupyText(job.location) || undefined,
          remote: job.remote === true || workMode === 'remote',
          workMode,
          employmentType,
          description: [gupyText(job.comp_summary), gupyText(job.description_text)].filter(Boolean).join('\\n\\n') || title,
          publishedAt: gupyText(job.published_at) || undefined,
        };
      } catch {
        detailFailed = true;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(2, jobs.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, records.filter(Boolean), {
    observedAt: listing.observedAt,
    sourceName: source.name,
    sourceUrl: listUrl,
  });
  return detailFailed ? { vacancies, partial: true } : vacancies;
}

async function fetchSeamlessHiringBoard(
  source: VacancySourceConfig,
  board: string,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(board)) {
    throw new Error('seamlesshiring: invalid tenant slug');
  }
  const pageSize = 100;
  const maxJobs = 50_000;
  const origin = `https://${board}.seamlesshiring.com`;
  const firstUrl = `${origin}/v2/jobs/job-list?limit=${pageSize}&page=1`;
  if (source.targetUrl !== firstUrl) throw new Error('seamlesshiring: unexpected listing URL');

  let total = -1;
  let lastPage = 0;
  let observedAt = new Date().toISOString();
  const records: unknown[] = [];
  for (let page = 1; page <= 500; page += 1) {
    const url = `${origin}/v2/jobs/job-list?limit=${pageSize}&page=${page}`;
    const result = await fetchJsonPayload({ url });
    if (page === 1) observedAt = result.observedAt;
    const response = objectRecord(result.payload);
    if (response.status !== 'success' || Number(response.status_code) !== 200) {
      throw new Error('seamlesshiring: listing response was not successful');
    }
    const jobs = objectRecord(objectRecord(response.data).jobs);
    if (!Array.isArray(jobs.data)) throw new Error('seamlesshiring: listing jobs missing');
    const declaredTotal = Number(jobs.total);
    const declaredLastPage = Number(jobs.last_page);
    const currentPage = Number(jobs.current_page);
    const perPage = Number(jobs.per_page);
    if (!Number.isInteger(declaredTotal) || declaredTotal < 0 || declaredTotal > maxJobs) {
      throw new Error('seamlesshiring: total outside supported range');
    }
    const expectedLastPage = Math.max(1, Math.ceil(declaredTotal / pageSize));
    if (page === 1) {
      total = declaredTotal;
      lastPage = declaredLastPage;
      if (lastPage !== expectedLastPage) throw new Error('seamlesshiring: inconsistent last_page');
    } else if (declaredTotal !== total || declaredLastPage !== lastPage) {
      throw new Error('seamlesshiring: listing totals changed while paging');
    }
    if (currentPage !== page || perPage !== pageSize) {
      throw new Error('seamlesshiring: unexpected page metadata');
    }
    const expectedRows = Math.max(0, Math.min(pageSize, total - (page - 1) * pageSize));
    if (jobs.data.length !== expectedRows) throw new Error('seamlesshiring: incomplete listing page');

    for (const value of jobs.data) {
      const job = objectRecord(value);
      const id = gupyText(job.id);
      const title = gupyText(job.title);
      if (!/^\d+$/.test(id) || Number(id) <= 0 || !title) {
        throw new Error('seamlesshiring: posting is missing its id or title');
      }
      const company = objectRecord(job.company);
      const locationDetails = objectRecord(job.location_details);
      const country = objectRecord(locationDetails.country);
      const city = gupyText(job.city);
      const place = gupyText(job.location);
      const location = city.toLowerCase() === place.toLowerCase() ? city : [city, place].filter(Boolean).join(', ');
      const workStyle = gupyText(job.work_style).toLowerCase();
      const workMode = workStyle === 'remote' ? 'remote' : workStyle === 'hybrid' ? 'hybrid' : ['onsite', 'on-site', 'on_site'].includes(workStyle) ? 'onsite' : undefined;
      records.push({
        externalId: id,
        url: `${origin}/job/view/${id}`,
        title,
        company: gupyText(company.name) || source.name,
        location: location || undefined,
        countries: gupyText(country.country_code) ? [gupyText(country.country_code)] : undefined,
        remote: workMode === 'remote',
        workMode,
        employmentType: gupyText(job.job_type) || undefined,
        description: [gupyText(job.summary), gupyText(job.details)].filter(Boolean).join('\n\n') || title,
        publishedAt: gupyText(job.created_at) || gupyText(job.post_date) || undefined,
      });
    }
    if (page === lastPage) break;
    if (page === 500) throw new Error('seamlesshiring: listing exceeded page limit');
  }
  if (records.length !== total) throw new Error('seamlesshiring: listed count does not match total');
  return normalizeJsonSource(source.id, records, {
    observedAt,
    sourceName: source.name,
    sourceUrl: firstUrl,
  });
}

async function fetchRecruiterCoKrBoard(
  source: VacancySourceConfig,
  board: string,
): Promise<UnifiedVacancy[] | SourceReading> {
  const host = board.trim().toLowerCase();
  if (host.length > 253 || !/^(?=.{3,253}$)(?!.*\.\.)(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i.test(host)) {
    throw new Error('recruiter_co_kr: invalid career host');
  }
  const api = 'https://api-recruiter.recruiter.co.kr';
  const listUrl = `${api}/position/v1/jobflex`;
  if (source.targetUrl !== listUrl) throw new Error('recruiter_co_kr: unexpected listing URL');
  const headers = { prefix: host };
  const pageSize = 100;
  const maxPages = 100;
  const listPage = async (page: number) => fetchJsonPayload({
    url: listUrl,
    method: 'POST',
    headers,
    body: {
      pageableRq: { page, size: pageSize },
      filter: { resumeLanguageTypeList: ['KOR'] },
    },
  });

  const first = await listPage(1);
  const firstPayload = objectRecord(first.payload);
  const firstPagination = objectRecord(firstPayload.pagination);
  const totalPages = Number(firstPagination.totalPages);
  if (!Number.isInteger(totalPages) || totalPages < 0 || totalPages > maxPages) {
    throw new Error('recruiter_co_kr: invalid totalPages');
  }
  const pages = Math.max(1, totalPages);
  const rows: unknown[] = [];
  const seen = new Set<string>();
  const acceptPage = (payload: unknown, page: number) => {
    const response = objectRecord(payload);
    if (!Array.isArray(response.list)) throw new Error(`recruiter_co_kr: page ${page} has no list`);
    for (const value of response.list) {
      const row = objectRecord(value);
      const id = gupyText(row.positionSn);
      if (!/^\d+$/.test(id) || Number(id) <= 0 || seen.has(id)) continue;
      seen.add(id);
      if (gupyText(row.submissionStatus) !== 'POST_SUBMISSION') rows.push(row);
    }
  };
  acceptPage(firstPayload, 1);
  for (let page = 2; page <= pages; page += 1) {
    const result = await listPage(page);
    acceptPage(result.payload, page);
  }

  const records: unknown[] = new Array(rows.length);
  let cursor = 0;
  let detailFailed = false;
  const detailWorker = async () => {
    while (cursor < rows.length) {
      const index = cursor++;
      const row = objectRecord(rows[index]);
      const id = gupyText(row.positionSn);
      const title = gupyText(row.title);
      const url = `https://${host}/career/jobs/${id}`;
      try {
        const detail = await fetchJsonPayload({
          url: `${api}/position/v2/jobflex/${encodeURIComponent(id)}`,
          headers,
        });
        const body = gupyText(objectRecord(detail.payload).jobDescription);
        if (!body) detailFailed = true;
        records[index] = {
          externalId: id,
          url,
          title,
          company: source.name,
          description: body || title,
          publishedAt: gupyText(row.startDateTime) || undefined,
        };
      } catch {
        detailFailed = true;
        records[index] = { externalId: id, url, title, company: source.name, description: title };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(2, rows.length) }, () => detailWorker()));
  const vacancies = normalizeJsonSource(source.id, records.filter(Boolean), {
    observedAt: first.observedAt,
    sourceName: source.name,
    sourceUrl: listUrl,
  });
  return detailFailed ? { vacancies, partial: true } : vacancies;
}

async function fetchTextAtsBoard(
  source: VacancySourceConfig,
  url: string,
  accept: string,
): Promise<UnifiedVacancy[]> {
  const body = await withRequestTimeout(JSON_SOURCE_TIMEOUT_MS, async (signal) => {
    const res = await fetch(url, {
      headers: { ...FETCH_HEADERS, Accept: accept },
      signal,
    });
    if (!res.ok) throw unreachableError(res);
    return res.text();
  });
  const observedAt = new Date().toISOString();
  return normalizeJsonSource(source.id, body, {
    observedAt,
    sourceName: source.name,
    sourceUrl: url,
  });
}

/**
 * A refusing board keeps its status and headers on the error: the scheduler
 * reads `Retry-After` from them, and a 429 from a careers site (Microsoft,
 * 03.11) then waits as long as the site asked instead of being retried blind.
 */
function unreachableError(res: Response): Error {
  return Object.assign(new Error(`vacancy_source_unreachable: ${res.status}`), {
    statusCode: res.status,
    headers: res.headers,
  });
}

async function readJsonPage(
  source: VacancySourceConfig,
  request: PagedRequest,
): Promise<UnifiedVacancy[]> {
  const { payload, observedAt } = await fetchJsonPayload(request);
  // Имя источника нужно разбору: доски Lever и Ashby не публикуют работодателя
  // в записи, и назвать его может только реестр (B202).
  return normalizeJsonSource(source.id, payload, {
    observedAt,
    sourceName: source.name,
    sourceUrl: request.url,
  });
}

async function fetchJsonPayload(
  request: PagedRequest,
  fetchStealth: typeof fetchWithStealthFallback = fetchWithStealthFallback,
): Promise<{ payload: unknown; observedAt: string }> {
  const mergedHeaders = mergeHeaders(
    {
      ...FETCH_HEADERS,
      Accept: 'application/json',
      ...(request.method === 'POST' ? { 'Content-Type': 'application/json' } : {}),
    },
    request.headers,
  );
  return withRequestTimeout(jsonSourceTimeoutMs(request.url), (signal) =>
    readJsonPayload(request, mergedHeaders, signal, fetchStealth),
  );
}

async function readJsonPayload(
  request: PagedRequest,
  mergedHeaders: Record<string, string>,
  signal: AbortSignal,
  fetchStealth: typeof fetchWithStealthFallback,
): Promise<{ payload: unknown; observedAt: string }> {
  const res = await fetch(request.url, {
    method: request.method ?? 'GET',
    headers: mergedHeaders,
    ...(request.method === 'POST' ? { body: JSON.stringify(request.body ?? {}) } : {}),
    signal,
  });
  if (!res.ok) {
    const errorBody = await res.text().catch(() => '');
    if (isCloudflareChallenge(res.status, errorBody)) {
      const stealthRes = await fetchStealth(request.url, {
        method: request.method,
        headers: mergedHeaders,
        body: request.body,
      });
      if (stealthRes.status >= 200 && stealthRes.status < 300) {
        try {
          return {
            payload: JSON.parse(stealthRes.body),
            observedAt: new Date().toISOString(),
          };
        } catch {
          throw new Error('vacancy_source_payload_unreadable');
        }
      }
    }
    throw unreachableError(res);
  }
  const observedAt = new Date().toISOString();
  return { payload: await res.json(), observedAt };
}

function isTimeoutError(err: unknown): boolean {
  return err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
}

/**
 * One timed-out first page is retried once after a pause (Apple 03.11, Amazon
 * 02.11): a single slow answer must not fail a poll that has read nothing yet.
 * Later pages are not retried; their failure already keeps the pages read.
 */
async function fetchFirstPageOnce(
  request: PagedRequest,
  isFirst: boolean,
  pause: () => Promise<void>,
  fetchStealth?: typeof fetchWithStealthFallback,
): Promise<Awaited<ReturnType<typeof fetchJsonPayload>>> {
  try {
    return await fetchJsonPayload(request, fetchStealth);
  } catch (err) {
    if (!isFirst || !isTimeoutError(err)) throw err;
    await pause();
    return fetchJsonPayload(request, fetchStealth);
  }
}

/**
 * Постраничная площадка (B216): опрос читает не больше `pagesPerSync` страниц
 * и, если площадка отдала не всё, называет чтение частичным — движок тогда
 * дополняет срез, а не заменяет его. Первая страница обязана прочитаться:
 * отказ на ней — отказ площадки, а не «ноль вакансий».
 */
async function fetchPagedJsonApi(
  source: VacancySourceConfig,
  sleep: (ms: number) => Promise<void>,
  now: () => number,
  fetchStealth?: typeof fetchWithStealthFallback,
): Promise<SourceReading> {
  const plan = pagingPlanFor(source.id);
  if (!plan) throw new Error(`vacancy_source_paging_missing: ${source.id}`);
  const vacancies: UnifiedVacancy[] = [];
  let request: PagedRequest | null = plan.first(source.targetUrl, now());
  let pagesRead = 0;
  while (request && pagesRead < plan.pagesPerSync) {
    // Джиттер паузы: ровный такт выглядит роботом; ±25 % ломает регулярность,
    // не ускоряя опрос заметно (B218 security-review).
    if (pagesRead > 0) await sleep(jitter(plan.delayMs, now));
    let fetchedPage: Awaited<ReturnType<typeof fetchJsonPayload>>;
    try {
      fetchedPage = await fetchFirstPageOnce(
        request,
        pagesRead === 0,
        () => sleep(plan.delayMs * 4),
        fetchStealth,
      );
    } catch (err) {
      // Сбой на первой странице — ошибка источника. Дальше он обрывает только
      // окно: прочитанное уходит частичным чтением, а не выбрасывается
      // целиком (Indeed 31.10: 46 опросов подряд «fetch failed»).
      if (pagesRead === 0) throw err;
      return { vacancies, partial: true };
    }
    const { payload, observedAt } = fetchedPage;
    vacancies.push(
      ...normalizeJsonSource(source.id, payload, {
        observedAt,
        sourceName: source.name,
        sourceUrl: request.url,
      }),
    );
    pagesRead += 1;
    request = plan.next(request, payload);
  }
  return { vacancies, partial: plan.fanWindow === true || request !== null };
}

/** LinkedIn — гостевой список, свой HTML-разбор и вежливый темп (B218). */
/** Общий гостевой поиск берёт слоты из того же бюджета, что компании и резолвер (B622). */
/** B646-5: Paycom листается сам (JWT портала); частичность решает fetchPaycomBoard. */
async function fetchPaycomSource(
  source: VacancySourceConfig,
  board: string,
  sleep: (ms: number) => Promise<void>,
): Promise<SourceReading> {
  const { payload, partial } = await fetchPaycomBoard(board, fetch, sleep);
  const vacancies = normalizeJsonSource(source.id, payload, {
    observedAt: new Date().toISOString(),
    sourceName: source.name,
  });
  return { vacancies, partial };
}

async function fetchLinkedinGuestSource(
  sleep: (ms: number) => Promise<void>,
  budget: LinkedinGuestBudget,
  linkedinFetch: typeof fetch,
): Promise<SourceReading> {
  return fetchLinkedinGuest({
    fetchPage: async (url, headers) => {
      // Слот бюджета ждётся до тайм-аута страницы: ожидание очереди — не медленная сеть.
      await budget.acquire('guest');
      // Per page, not per poll: one slow page ends the run with what was read.
      return withRequestTimeout(LINKEDIN_PAGE_TIMEOUT_MS, async (signal) => {
        const res = await linkedinFetch(url, { headers, signal });
        if (res.status === 429 || res.status === 999) budget.markRateLimited();
        return { status: res.status, body: res.ok ? await res.text() : '' };
      });
    },
    sleep,
    observedAt: new Date().toISOString(),
  });
}

export const BAYT_PAGES_PER_SYNC = 5;
import { readJsonLdPostings } from './freehire/jsonLdPosting';
export const BAYT_DELAY_MS = 1_000;

function baytRequestUrl(targetUrl: string, query?: string, page = 1): string {
  const url = new URL(targetUrl);
  const keyword = query?.trim() || url.searchParams.get('q') || 'software engineer';
  url.searchParams.set('q', keyword);
  url.searchParams.set('page', String(page));
  return url.toString();
}

/** Bayt — HTML-выдача скрейпера, постраничный обход с Obscura stealth (B218). */
async function fetchBaytSource(
  source: VacancySourceConfig,
  sleep: (ms: number) => Promise<void>,
  now: () => number,
  options?: { query?: string },
  fetchStealth: typeof fetchWithStealthFallback = fetchWithStealthFallback,
): Promise<SourceReading> {
  const vacancies: UnifiedVacancy[] = [];
  const observedAt = new Date().toISOString();
  let partial = false;

  for (let page = 1; page <= BAYT_PAGES_PER_SYNC; page += 1) {
    if (page > 1) await sleep(jitter(BAYT_DELAY_MS, now));
    const pageUrl = baytRequestUrl(source.targetUrl, options?.query, page);
    const result = await fetchStealth(pageUrl, {
      method: 'GET',
      headers: baytHeaders(),
    });

    if (result.status === 429) {
      if (page === 1) throw new Error('vacancy_source_unreachable: 429');
      return { vacancies, partial: true };
    }
    if (result.status < 200 || result.status >= 400) {
      if (page === 1) throw new Error(`vacancy_source_unreachable: ${result.status}`);
      return { vacancies, partial: true };
    }

    const pageVacancies = normalizeBaytHtml(
      result.body,
      { observedAt, sourceName: source.name, sourceUrl: pageUrl },
      source.id,
    );

    if (pageVacancies.length === 0) {
      partial = false;
      break;
    }
    vacancies.push(...pageVacancies);
    if (page === BAYT_PAGES_PER_SYNC) {
      partial = true;
    }
  }

  return { vacancies, partial };
}

/** Crossover: sitemap → открытые вакансии, Kentico без ключа → описания (B217). */
async function fetchCrossoverSource(source: VacancySourceConfig): Promise<SourceReading> {
  const observedAt = new Date().toISOString();
  return fetchCrossover(
    { sitemapUrl: source.targetUrl, kontentUrl: CROSSOVER_KONTENT_URL },
    {
      fetchText: async (url) => {
        return withRequestTimeout(JSON_SOURCE_TIMEOUT_MS, async (signal) => {
          const res = await fetch(url, {
            headers: { ...FETCH_HEADERS, Accept: 'application/xml, text/xml' },
            signal,
          });
          if (!res.ok) throw new Error(`vacancy_source_unreachable: ${res.status}`);
          return res.text();
        });
      },
      fetchJson: async (url) => (await fetchJsonPayload({ url })).payload,
      observedAt,
    },
  );
}

/** Only the sources whose live probe proved they honour a query get one. */
const QUERY_PARAMETER: Readonly<Record<string, string>> = {
  'src-getonbrd': 'query',
  'src-habr-career': 'q',
  'src-hh-rss': 'text',
};

function withQuery(source: VacancySourceConfig, query?: string): string {
  const parameter = QUERY_PARAMETER[source.id];
  if (!parameter || !query?.trim()) return source.targetUrl;
  const url = new URL(source.targetUrl);
  url.searchParams.set(parameter, query.trim());
  return url.toString();
}

async function fetchRssFeed(
  source: VacancySourceConfig,
  options?: { query?: string },
): Promise<UnifiedVacancy[]> {
  try {
    const url = withQuery(source, options?.query);
    const xml = await withRequestTimeout(15_000, async (signal) => {
      const res = await fetchPublicResource(url, {
        headers: {
          ...FETCH_HEADERS,
          Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml',
        },
        signal,
      });
      if (!res.ok) throw new Error(`vacancy_source_unreachable: ${res.status}`);
      return readBoundedText(res, MAX_RSS_FEED_BYTES);
    });
    const observedAt = new Date().toISOString();
    return parseRssJobFeed(xml, {
      sourceId: source.id,
      sourceUrl: url,
      ...(source.companyKey ? { companyName: source.name } : {}),
      // Имя площадки — не имя работодателя: агрегатор печатал себя в поле
      // нанимателя у каждой своей записи. Работодателя называет сама запись.
      employerShape: source.employerShape,
      observedAt,
    });
  } catch (reason) {
    throw reason instanceof Error ? reason : new Error('vacancy_source_unreachable');
  }
}

/**
 * Читает `robots.txt` площадки. Отдельный короткий запрос: правило обхода
 * нужно до самого обхода, и ждать его дольше нескольких секунд бессмысленно —
 * недоступное правило не запрещает и не разрешает (B204).
 */
export const fetchRobotsTxt: RobotsFetcher = async (robotsUrl) => {
  try {
    const res = await fetchPublicResource(robotsUrl, {
      headers: { ...FETCH_HEADERS, Accept: 'text/plain' },
      signal: AbortSignal.timeout(8_000),
    });
    return {
      status: res.status,
      body: res.ok ? await readBoundedText(res, MAX_ROBOTS_BYTES) : null,
    };
  } catch {
    return { status: 0, body: null };
  }
};

export interface MultiSourceFetcherDeps {
  readonly getKnownVacancy?: (id: string) => UnifiedVacancy | undefined;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly now?: () => number;
  readonly fetchWithStealth?: typeof fetchWithStealthFallback;
  readonly linkedinCrawlerDeps?: LinkedinCrawlerDeps;
  readonly fetchLinkedinCrawler?: (deps?: LinkedinCrawlerDeps) => Promise<SourceReading>;
  /** Карточки поиска вакансий на сессиях пула (решение владельца 03.11); всегда частичное чтение. */
  readonly readLinkedinPoolJobs?: () => SourceReading;
  /** Общий на процесс бюджет гостевых запросов LinkedIn (B622). */
  readonly linkedinBudget?: LinkedinGuestBudget;
  /** B626: fetch для linkedin.com (ротация Webshare); без него — прямой fetch. */
  readonly linkedinFetch?: typeof fetch;
  /** B643: один рендер в браузере для страницы карьеры, нарисованной скриптом. */
  readonly renderScriptPage?: RenderScriptPage;
  /** B817 этап 4: правила чтения, найденные агентом разбора; без них страница читается обычным каскадом. */
  readonly readingRules?: ReadingRuleRuntime;
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Сливает заголовки так, что заголовки площадки заменяют общие по имени без
 * учёта регистра: `Content-Type` и `content-type` — один заголовок, и оставить
 * оба нельзя (Indeed видит склейку через запятую как CSRF, B218).
 */
function mergeHeaders(
  base: Record<string, string>,
  overrides?: Readonly<Record<string, string>>,
): Record<string, string> {
  if (!overrides) return base;
  const result = new Map<string, [string, string]>();
  for (const [key, value] of Object.entries(base)) result.set(key.toLowerCase(), [key, value]);
  for (const [key, value] of Object.entries(overrides)) result.set(key.toLowerCase(), [key, value]);
  return Object.fromEntries(result.values());
}

/** Пауза ±25 % от базовой: обход не должен идти ровным тактом (B218). */
function jitter(baseMs: number, now: () => number): number {
  const spread = baseMs * 0.5;
  return Math.round(baseMs - spread / 2 + ((now() % 1000) / 1000) * spread);
}

/**
 * Веер обхода hh.ru. Координатор сам решает, быстрый это тик или глубокий, и
 * отдаёт улов одним пакетом: пересобирать пул на каждой странице нельзя — на
 * сорока тысячах записей это четыре секунды за раз (замер B214).
 *
 * Любой тик — частичное чтение: быстрый видит только свежие сутки, а глубокий
 * отдаёт лишь то, что успел прочитать за тик. Иначе каждые двадцать минут пул
 * схлопывался бы до одного чтения — ровно это и случилось на проде (B214).
 * Снятие невиденного делает последний тик глубокого прохода через
 * `dropObservedBefore` (B219).
 */
async function fetchHhSearchBatch(coordinator?: HhCrawlCoordinator): Promise<SourceReading> {
  if (!coordinator) {
    // Источник включён, а обход не собран: это поломка сборки, а не пустая
    // выдача. Молчаливый ноль здесь спрятал бы причину (B199).
    throw new Error('hh_crawl_coordinator_missing');
  }
  const result = await coordinator.collect();
  return {
    vacancies: [...result.vacancies],
    partial: true,
    ...(result.dropObservedBefore ? { dropObservedBefore: result.dropObservedBefore } : {}),
  };
}

function fetchNamedCorporateEndpoint(
  source: VacancySourceConfig,
): Promise<UnifiedVacancy[] | SourceReading> | null {
  const jsonEndpoint = CORPORATE_JSON_ENDPOINTS.find(
    (e) => source.id === `src-${e.id}` || source.id === e.id,
  );
  if (jsonEndpoint) {
    return fetchCorporateJsonApiVacancies(jsonEndpoint);
  }

  const nextDataEndpoint = NEXT_DATA_CAREER_ENDPOINTS.find(
    (e) => source.id === `src-${e.id}` || source.id === e.id,
  );
  if (nextDataEndpoint) {
    return fetchNextDataVacancies(nextDataEndpoint);
  }

  const htmlEndpoint = CORPORATE_HTML_ENDPOINTS.find(
    (e) => source.id === `src-${e.id}` || source.id === e.id,
  );
  if (htmlEndpoint) {
    return fetchCorporateHtmlVacancies(htmlEndpoint);
  }

  const linkedinTarget = LINKEDIN_GROUP_B_TARGETS.find(
    (t) => source.id === `src-linkedin-${t.slug}`,
  );
  if (linkedinTarget) {
    return fetchLinkedinCompanyVacancies(linkedinTarget);
  }

  return null;
}

async function fetchJsonOrCareerSite(
  source: VacancySourceConfig,
  options: { query?: string } | undefined,
  deps: MultiSourceFetcherDeps,
  sleep: (ms: number) => Promise<void>,
  now: () => number,
  linkedinBudget: LinkedinGuestBudget,
): Promise<UnifiedVacancy[] | SourceReading> {
  if (source.linkedinOrgId) {
    const target = {
      slug: source.companyKey ?? source.linkedinOrgId,
      company: source.name.replace(/ \(LinkedIn\)$/, ''),
      organizationId: source.linkedinOrgId,
    };
    return fetchLinkedinCompanyVacancies(target, {
      sourceId: source.id,
      maxPages: 10,
      customFetch: budgetedFetch(linkedinBudget, 'companies', deps.linkedinFetch ?? fetch),
    });
  }
  if (source.type === 'career_site' && source.id === YC_WORK_AT_STARTUP_SOURCE_ID) {
    return fetchYcWorkAtStartup(source);
  }
  const named = fetchNamedCorporateEndpoint(source);
  if (named) return named;

  if (source.type === 'career_site' && source.id === BAYT_SOURCE_ID) {
    return fetchBaytSource(source, sleep, now, options, deps.fetchWithStealth);
  }
  if (source.type === 'career_site') {
    const generic = () =>
      fetchGenericCorporateVacancies(source, deps.fetchWithStealth, deps.renderScriptPage);
    return deps.readingRules ? deps.readingRules.read(source, generic) : generic();
  }
  if (source.type === 'json_api') {
    if (freehireFeedFor(source.id)) return fetchFreehireFeed(source.id, source.name);
    if (source.id === CROSSOVER_SOURCE_ID) return fetchCrossoverSource(source);
    if (source.id === LINKEDIN_SOURCE_ID)
      return fetchLinkedinGuestSource(sleep, linkedinBudget, deps.linkedinFetch ?? fetch);
    if (source.id === BAYT_SOURCE_ID) {
      return fetchBaytSource(source, sleep, now, options, deps.fetchWithStealth);
    }
    const board = parseAtsBoardSourceId(source.id);
    if (board?.provider === 'paycom') return fetchPaycomSource(source, board.board, sleep);
    if (pagingPlanFor(source.id)) {
      return fetchPagedJsonApi(source, sleep, now, deps.fetchWithStealth);
    }
    return fetchJsonApi(source, options, deps);
  }
  throw new Error(`vacancy_source_type_unsupported: ${source.type}`);
}

export function buildMultiSourceFetcher(
  hh: HhSearch,
  remotive: RemotiveSearch,
  crawlCoordinator?: HhCrawlCoordinator,
  deps: MultiSourceFetcherDeps = {},
): SourceFetcher {
  const sleep = deps.sleep ?? defaultSleep;
  const now = deps.now ?? Date.now;
  const linkedinBudget = deps.linkedinBudget ?? createLinkedinGuestBudget({ sleep, now });
  return async (source, options) => {
    if (source.type === 'hh') {
      const sample = await hh({ text: options?.query || 'Developer', perPage: 20 });
      return hhSampleToUnified(sample, source.id);
    }
    if (source.type === 'remotive') {
      const sample = await remotive({ text: options?.query || 'Engineer', perPage: 20 });
      return remotiveSampleToUnified(sample, source.id);
    }
    if (source.type === 'telegram') return fetchTelegramChannel(source, sleep);
    if (source.type === 'rss') return fetchRssFeed(source, options);
    if (source.type === 'career_site' || source.type === 'json_api') {
      return fetchJsonOrCareerSite(source, options, deps, sleep, now, linkedinBudget);
    }
    if (source.type === 'hh_search') return fetchHhSearchBatch(crawlCoordinator);
    if (source.id === 'src-linkedin-crawler') {
      // Только карточки пула; без читателя источник пуст (старый краулер Obscura не вызывается).
      return deps.readLinkedinPoolJobs?.() ?? { vacancies: [], partial: true };
    }
    // An unimplemented source type has not been measured, so it must not report
    // a successful empty reading (B161).
    throw new Error(`vacancy_source_type_unsupported: ${source.type}`);
  };
}
