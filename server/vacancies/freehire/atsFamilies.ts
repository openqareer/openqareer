import type { DetailTextSource } from '../detailTextSources';
import type { UnifiedVacancy } from '../../domain/unifiedVacancy';
import { htmlToFeedText } from '../../connectors/feedText';
import { asArray, fromIso, fromLooseDate, numeric, record, text } from '../jsonVacancyRecord';
import { feed, REMOTE_RE, type FreehireFeed, type Row } from './feedKit';
import { sitemapFeed } from './sitemapJsonLdFeed';
import { readJsonLdPostings, type JsonLdPosting } from './jsonLdPosting';

/* eslint-disable max-lines, max-lines-per-function -- Each provider adapter keeps its bounded fetch, validation, pagination and normalization path together. */

/**
 * ATS, которых у нас не было (B641, третья очередь): iCIMS, Jobvite, Oracle
 * Recruiting Cloud. Перенос `icims.go`, `jobvite.go`, `oracle.go` проекта
 * github.com/strelov1/freehire (MIT, © 2026 freehire contributors).
 *
 * - iCIMS: sitemap доски называет вакансии, страница — оболочка, а фрагмент
 *   `?in_iframe=1` отдаёт JobPosting.
 * - Jobvite: страница `/jobs` перечисляет все вакансии ссылками, страница
 *   вакансии несёт JobPosting; работодатель — сама доска.
 * - Oracle: публичный JSON списка требований, текст — в карточке.
 */
export interface AtsBoardEntry {
  readonly provider:
    | 'icims'
    | 'jobvite'
    | 'oracle'
    | 'successfactors'
    | 'radancy'
    | 'deel'
    | 'hirebridge'
    | 'hireclick'
    | 'oorwin'
    | 'humanbit'
    | 'scalis'
    | 'northstone'
    | 'rapyd'
    | 'selfrecruit'
    | 'hrsmart'
    | 'ismartrecruit'
    | 'huntflow'
    | 'intervieweb'
    | 'inploi'
    | 'peoplesoft'
    | 'prospective'
    | 'recruitingsolutions'
    | 'talentadore'
    | 'vouch'
    | 'talentglade'
    | 'itechart'
    | 'apploi';
  /** iCIMS и Jobvite — слаг; Oracle — `host/site`. */
  readonly board: string;
  readonly company: string;
  /** Вакансий в живом ответе при проверке доски. */
  readonly jobs: number;
  /** Public employer page, kept separate from the provider's listing endpoint. */
  readonly publicUrl?: string;
}

const slugId = (board: string): string => board.toLowerCase().replace(/[^a-z0-9]+/g, '-');

export function atsFeedId(entry: Pick<AtsBoardEntry, 'provider' | 'board'>): string {
  return `${entry.provider}-${slugId(entry.board)}`;
}

function radancyFeed(entry: AtsBoardEntry): FreehireFeed {
  return sitemapFeed({
    id: atsFeedId(entry),
    name: `${entry.company} (Radancy)`,
    company: entry.company,
    market: 'Международный',
    sitemapUrl: `https://${entry.board}/sitemap.xml`,
    vacancyPattern: /\/job\/.*\/(\d+)\/?$/,
    boardOwnsCompany: true,
  });
}

function successfactorsFeed(entry: AtsBoardEntry): FreehireFeed {
  return sitemapFeed({
    id: atsFeedId(entry),
    name: `${entry.company} (SuccessFactors)`,
    company: entry.company,
    market: 'Международный',
    sitemapUrl: `https://${entry.board}/job_sitemap.xml`,
    vacancyPattern: /\/(\d+)(?:-[^/]+)?\/?$/,
    boardOwnsCompany: true,
  });
}

function icimsFeed(entry: AtsBoardEntry): FreehireFeed {
  return sitemapFeed({
    id: atsFeedId(entry),
    name: `${entry.company} (iCIMS)`,
    company: entry.company,
    market: 'Международный',
    sitemapUrl: `https://careers-${entry.board}.icims.com/sitemap.xml`,
    vacancyPattern: /\/jobs\/(\d+)\//,
    postingUrl: (url) => `${url.split('?')[0]}?in_iframe=1`,
    boardOwnsCompany: true,
  });
}

const between = (html: string, start: RegExp, end: RegExp): string => {
  const from = html.search(start);
  if (from < 0) return '';
  const rest = html.slice(from).replace(start, '');
  const to = rest.search(end);
  return to < 0 ? rest : rest.slice(0, to);
};

/** Страница Jobvite без JobPosting: заголовок, место и текст из разметки доски. */
export function jobviteHtmlPosting(html: string): JsonLdPosting | undefined {
  const title = htmlToFeedText(between(html, /<h2[^>]*class="jv-header"[^>]*>/, /<\/h2>/)).trim();
  if (!title) return undefined;
  const meta = htmlToFeedText(between(html, /<p[^>]*class="jv-job-detail-meta"[^>]*>/, /<\/p>/))
    .split(/\n+/)
    .map((part) => part.trim().replace(/,$/, ''))
    .filter((part) => part && !/^Req\.?\s*Num/i.test(part));
  const description = between(
    html,
    /<div[^>]*class="jv-job-detail-description"[^>]*>/,
    /<div[^>]*class="jv-job-detail-bottom-actions"/,
  );
  return {
    title,
    company: '',
    description,
    location: meta.slice(1).join(', '),
    datePosted: '',
    remote: /remote/i.test(meta.join(' ')),
    identifier: '',
  };
}

function jobviteFeed(entry: AtsBoardEntry): FreehireFeed {
  return sitemapFeed({
    id: atsFeedId(entry),
    name: `${entry.company} (Jobvite)`,
    company: entry.company,
    market: 'Международный',
    sitemapUrl: `https://jobs.jobvite.com/${entry.board}/jobs`,
    listing: 'html',
    vacancyPattern: /\/job\/([A-Za-z0-9]+)(?:[/?#]|$)/,
    boardOwnsCompany: true,
    fallbackPosting: jobviteHtmlPosting,
  });
}

const ORACLE_PAGE = 100;

function oracleListUrl(host: string, site: string, offset: number): string {
  return (
    `https://${host}/hcmRestApi/resources/latest/recruitingCEJobRequisitions` +
    `?onlyData=true&expand=requisitionList.secondaryLocations` +
    // offset — внутри finder: верхний `&offset=` Oracle молча игнорирует (freehire).
    `&finder=findReqs;siteNumber=${site},limit=${ORACLE_PAGE},offset=${offset},sortBy=POSTING_DATES_DESC`
  );
}

/** Новых строк Oracle за опрос (по аналогии с sitemap, B641): крупная доска набирается за несколько опросов. */
export const ORACLE_ROWS_PER_POLL = 1_500;

interface OracleCursor {
  offset: number;
  rows: Map<string, Row>;
}

/** Прочитанное по доскам Oracle между опросами одного процесса. */
const oracleCursors = new Map<string, OracleCursor>();

export function resetOracleCursors(): void {
  oracleCursors.clear();
}

function oracleRow(host: string, site: string, r: Record<string, unknown>): Row {
  return {
    externalId: text(r.Id),
    title: text(r.Title),
    url: `https://${host}/hcmUI/CandidateExperience/en/sites/${site}/job/${text(r.Id)}`,
    location: text(r.PrimaryLocation),
    remote: REMOTE_RE.test(text(r.WorkplaceTypeCode)),
    publishedAt: fromIso(r.PostedDate),
  };
}

/**
 * Читает с курсора не больше ORACLE_ROWS_PER_POLL строк. Пока доска не дочитана —
 * частичное чтение только новых строк; дочитав, отдаёт полный срез и начинает новый круг.
 */
function oracleFeed(entry: AtsBoardEntry): FreehireFeed {
  const [host = '', site = ''] = entry.board.split('/');
  return feed(
    {
      id: atsFeedId(entry),
      name: `${entry.company} (Oracle)`,
      company: entry.company,
      market: 'Международный',
      homeUrl: `https://${host}/hcmUI/CandidateExperience/en/sites/${site}/jobs`,
    },
    async (client, delay) => {
      const cursor = oracleCursors.get(entry.board) ?? { offset: 0, rows: new Map() };
      oracleCursors.set(entry.board, cursor);
      const fresh: Row[] = [];
      let total = Number.POSITIVE_INFINITY;
      while (fresh.length < ORACLE_ROWS_PER_POLL && cursor.offset < total) {
        if (cursor.offset > 0 || fresh.length > 0) await client.pause(delay);
        let payload: unknown;
        try {
          payload = await client.getJson(oracleListUrl(host, site, cursor.offset));
        } catch (error) {
          // Первая страница опроса падает громко; дальше — отдаём уже прочитанное.
          if (fresh.length === 0) throw error;
          break;
        }
        const first = record(asArray(record(payload).items)?.[0]);
        total = numeric(first.TotalJobsCount) ?? 0;
        const rows = (asArray(first.requisitionList) ?? [])
          .map(record)
          .map((r) => oracleRow(host, site, r));
        if (rows.length === 0) break;
        cursor.offset += rows.length;
        for (const row of rows) cursor.rows.set(row.externalId, row);
        fresh.push(...rows);
      }
      if (cursor.offset < total) return { rows: fresh, partial: true };
      oracleCursors.delete(entry.board);
      return { rows: [...cursor.rows.values()], partial: false };
    },
  );
}

/** FreeHire's JSON-over-JSON endpoints answer a JSON string containing the actual document. */
function nestedJson(payload: unknown, provider: string): unknown {
  if (typeof payload !== 'string') return payload;
  try {
    return JSON.parse(payload) as unknown;
  } catch {
    throw new Error(`${provider}: nested JSON response is unreadable`);
  }
}

export function unflattenNuxtPayload(payload: unknown, provider = 'huntflow'): unknown {
  if (!Array.isArray(payload) || payload.length === 0) throw new Error(`${provider}: Nuxt payload is missing`);
  const raw = payload;
  const memo = new Map<number, unknown>();
  const visiting = new Set<number>();
  const hydrateRef = (value: unknown, depth: number): unknown => {
    if (typeof value !== 'number' || !Number.isInteger(value)) return value;
    return hydrate(value, depth + 1);
  };
  const hydrate = (index: number, depth: number): unknown => {
    if (depth > 100 || index < 0 || index >= raw.length) return undefined;
    if (memo.has(index)) return memo.get(index);
    if (visiting.has(index)) throw new Error(`${provider}: cyclic Nuxt payload reference`);
    visiting.add(index);
    const node = raw[index];
    let result: unknown;
    if (Array.isArray(node)) {
      if (typeof node[0] === 'string') result = node.length > 1 ? hydrateRef(node[1], depth) : undefined;
      else result = node.map((item) => hydrateRef(item, depth));
    } else if (node && typeof node === 'object') {
      result = Object.fromEntries(Object.entries(node).map(([key, value]) => [key, hydrateRef(value, depth)]));
    } else result = node;
    visiting.delete(index);
    memo.set(index, result);
    return result;
  };
  return hydrate(0, 0);
}

function findDeepRecord(node: unknown, predicate: (value: Record<string, unknown>) => boolean): Record<string, unknown> | undefined {
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findDeepRecord(item, predicate);
      if (found) return found;
    }
    return undefined;
  }
  if (!node || typeof node !== 'object') return undefined;
  const object = record(node);
  if (predicate(object)) return object;
  for (const value of Object.values(object)) {
    const found = findDeepRecord(value, predicate);
    if (found) return found;
  }
  return undefined;
}

/** Decode the embedded Next.js App Router flight chunks used by Deel's public board. */
function nextFlight(html: string, provider: string): string {
  const chunks: string[] = [];
  const push = /self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g;
  for (const match of html.matchAll(push)) {
    try {
      chunks.push(JSON.parse(match[1]!) as string);
    } catch {
      throw new Error(`${provider}: flight chunk is unreadable`);
    }
  }
  if (chunks.length === 0) throw new Error(`${provider}: flight payload is missing`);
  return chunks.join('');
}

function flightSlice(flight: string, key: string, open: '[' | '{'): string | undefined {
  const closing = open === '[' ? ']' : '}';
  const keyAt = flight.indexOf(key);
  if (keyAt < 0) return undefined;
  const start = flight.indexOf(open, keyAt + key.length);
  if (start < 0) return undefined;
  let depth = 0;
  let inString = false;
  for (let index = start; index < flight.length; index += 1) {
    const char = flight[index];
    if (inString) {
      if (char === '\\') index += 1;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === open) depth += 1;
    else if (char === closing && --depth === 0) return flight.slice(start, index + 1);
  }
  return undefined;
}

function nextFlightTextRows(flight: string): Map<string, string> {
  const bytes = Buffer.from(flight, 'utf8');
  const byteText = bytes.toString('latin1');
  const rows = new Map<string, string>();
  const marker = /[^0-9a-f]([0-9a-f]+):T([0-9a-f]+),/g;
  for (const match of byteText.matchAll(marker)) {
    const id = match[1];
    const length = Number.parseInt(match[2] ?? '', 16);
    if (!id || !Number.isSafeInteger(length) || length < 0) continue;
    const start = (match.index ?? 0) + match[0].length;
    rows.set(id, bytes.subarray(start, Math.min(start + length, bytes.length)).toString('utf8'));
  }
  return rows;
}

interface DeelPosting {
  readonly id: string;
  readonly title: string;
  readonly richtextDescription: string;
  readonly createdAt: string;
  readonly job?: { readonly jobLocations?: readonly { readonly location?: { readonly name?: string } }[] };
}

function deelFeed(entry: AtsBoardEntry): FreehireFeed {
  const board = entry.board.trim();
  return feed(
    {
      id: atsFeedId(entry),
      name: `${entry.company} (Deel)`,
      company: entry.company,
      market: 'Международный',
      homeUrl: `https://jobs.deel.com/${encodeURIComponent(board)}`,
    },
    async (client) => {
      if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/i.test(board))
        throw new Error('deel: invalid organisation slug');
      const html = await client.getText(`https://jobs.deel.com/${encodeURIComponent(board)}`);
      const flight = nextFlight(html, 'deel');
      const rawPostings = flightSlice(flight, '"jobPostings":', '[');
      if (!rawPostings) throw new Error('deel: jobPostings payload is missing');
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawPostings) as unknown;
      } catch {
        throw new Error('deel: jobPostings payload is unreadable');
      }
      if (!Array.isArray(parsed)) throw new Error('deel: jobPostings is not an array');
      const settingsRaw = flightSlice(flight, '"careerPageSettings":', '{');
      let company = entry.company;
      if (settingsRaw) {
        try {
          company = text(record(JSON.parse(settingsRaw)).preferredOrganizationName).trim() || company;
        } catch {
          // A missing optional display name falls back to the exact directory company.
        }
      }
      const textRows = nextFlightTextRows(flight);
      let references = 0;
      let resolved = 0;
      const rows: Row[] = [];
      let partial = false;
      for (const raw of parsed) {
        const posting = record(raw) as unknown as DeelPosting;
        const id = text(posting.id).trim();
        const title = text(posting.title).trim();
        if (!id || !title) {
          partial = true;
          continue;
        }
        let description = text(posting.richtextDescription);
        if (description.startsWith('$')) {
          references += 1;
          description = textRows.get(description.slice(1)) ?? '';
          if (description.trim()) resolved += 1;
        }
        const location = (posting.job?.jobLocations ?? [])
          .map((item) => text(item.location?.name).trim())
          .filter(Boolean)
          .join(', ');
        rows.push({
          externalId: id,
          title,
          company,
          location,
          remote: REMOTE_RE.test(`${title} ${location}`),
          description: description || title,
          url: `https://jobs.deel.com/${encodeURIComponent(board)}/job-details/${encodeURIComponent(id)}/overview`,
            publishedAt: text(posting.createdAt) ? fromIso(text(posting.createdAt)) : undefined,
        });
      }
      if (references > 0 && resolved === 0) throw new Error('deel: no rich-text references resolved');
      if (parsed.length > 0 && rows.length === 0) throw new Error('deel: no usable posting rows');
      return { rows, partial };
    },
  );
}

function hirebridgeFeed(entry: AtsBoardEntry): FreehireFeed {
  const board = entry.board.trim();
  const api = 'https://hbapi.hirebridge.com/careercenter/v2';
  return feed(
    {
      id: atsFeedId(entry),
      name: `${entry.company} (HireBridge)`,
      company: entry.company,
      market: 'Международный',
      homeUrl: `https://recruit.hirebridge.com/v3/CareerCenter/v2/?cid=${encodeURIComponent(board)}`,
    },
    async (client, delay, sourceId, getKnownVacancy) => {
      if (!/^[0-9]+$/.test(board)) throw new Error('hirebridge: invalid company id');
      const listUrl = `${api}/GetJobListings?cid=${encodeURIComponent(board)}&language=&nodesc=1`;
      const listing = nestedJson(await client.getJson(listUrl), 'hirebridge');
      if (!Array.isArray(listing)) throw new Error('hirebridge: listing array missing');
      if (listing.length > 50_000) throw new Error('hirebridge: listing exceeds safety limit');
      const rows: Row[] = [];
      let partial = false;
      let detailBudget = 25;
      for (const raw of listing) {
        const job = record(raw);
        const id = text(job.joblistid).trim();
        const companyId = text(job.companyid).trim();
        const title = text(job.jobtitle).trim();
        if (!id || !companyId || !title) {
          partial = true;
          continue;
        }
        const externalId = `${companyId}_${id}`;
        const detailUrl = new URL(`${api}/GetJobsWithDetails`);
        detailUrl.searchParams.set('cid', companyId);
        detailUrl.searchParams.set('jid', id);
        detailUrl.searchParams.set('locvalue', text(job.jobloc));
        detailUrl.searchParams.set('language', '');
        const publicUrl = new URL('/v3/CareerCenter/v2/details.aspx', 'https://recruit.hirebridge.com');
        publicUrl.searchParams.set('cid', companyId);
        publicUrl.searchParams.set('jid', id);
        publicUrl.searchParams.set('locvalue', text(job.jobloc));
        publicUrl.searchParams.set('language', '');
        const known = getKnownVacancy?.(`${sourceId}:${externalId}`);
        let description = text(job.description);
        if ((!known || known.description.trim() === known.title.trim()) && detailBudget > 0) {
          detailBudget -= 1;
          try {
            await client.pause(delay);
            const detail = nestedJson(await client.getJson(detailUrl.toString()), 'hirebridge');
            if (!Array.isArray(detail)) throw new Error('hirebridge: detail array missing');
            const first = record(detail[0]);
            if (detail.length > 0) description = text(first.description) || description;
          } catch {
            partial = true;
          }
        }
        rows.push({
          externalId,
          title,
          company: text(job.companyname) || entry.company,
          location: text(job.locations) || text(job.jobloccountryname) || text(job.jobloccountry),
          description,
          employmentType: hirebridgeEmploymentType(text(job.jobtypename)),
          url: publicUrl.toString(),
          publishedAt: text(job.createdate) ? fromLooseDate(text(job.createdate)) : undefined,
        });
      }
      if (listing.length > 0 && rows.length === 0) throw new Error('hirebridge: no usable posting rows');
      return { rows, partial };
    },
  );
}

function hirebridgeEmploymentType(raw: string): string | undefined {
  const words = raw.toLowerCase().split(/[^a-z]+/).filter(Boolean);
  if (words.some((word) => word === 'intern' || word === 'internship')) return 'internship';
  if (words.includes('part')) return 'part_time';
  if (words.some((word) => ['contract', 'contractor', 'temporary', 'temp'].includes(word))) return 'contract';
  if (words.includes('full')) return 'full_time';
  return undefined;
}

function hireclickFeed(entry: AtsBoardEntry): FreehireFeed {
  const board = entry.board.trim().toLowerCase();
  const origin = `https://${board}.hireclick.com`;
  return feed(
    {
      id: atsFeedId(entry),
      name: `${entry.company} (HireClick)`,
      company: entry.company,
      market: 'Международный',
      homeUrl: `${origin}/jobboard/jobboard.aspx`,
      // HireClick publishes Crawl-delay: 10 for ordinary user agents.
      pageDelayMs: 10_000,
    },
    async (client, delay, sourceId, getKnownVacancy) => {
      if (!/^[a-z0-9][a-z0-9-]*$/.test(board)) throw new Error('hireclick: invalid tenant slug');
      const boardPage = await client.getText(`${origin}/jobboard/jobboard.aspx`);
      const input = /<input\b(?=[^>]*\bid=["']hdnOrgGuid["'])(?=[^>]*\bvalue=["']([^"']+)["'])[^>]*>/i.exec(boardPage);
      const guid = input?.[1]?.trim() ?? '';
      if (!guid) throw new Error('hireclick: organisation id is missing from board page');
      await client.pause(delay);
      const listUrl = new URL('/api/Controllers/JobBoard/GetSettingsAndJobs', origin);
      listUrl.searchParams.set('orgGUID', guid);
      const listing = record(nestedJson(await client.getJson(listUrl.toString()), 'hireclick'));
      if (!Array.isArray(listing.JobList)) throw new Error('hireclick: job list missing');
      if (listing.JobList.length > 50_000) throw new Error('hireclick: listing exceeds safety limit');
      const rows: Row[] = [];
      let partial = false;
      let detailBudget = 1;
      const seen = new Set<string>();
      for (const raw of listing.JobList) {
        const job = record(raw);
        const href = text(job.JobURL).trim();
        const id = /\/jb\/[^/]+\/view\/(\d+)/i.exec(href)?.[1] ?? '';
        const title = text(job.JobTitle).trim();
        if (!id || !title || seen.has(id)) {
          if (!id || !title) partial = true;
          continue;
        }
        seen.add(id);
        const publicUrl = new URL(href, origin);
        if (publicUrl.protocol !== 'https:' || publicUrl.hostname.toLowerCase() !== `${board}.hireclick.com`) {
          partial = true;
          continue;
        }
        const known = getKnownVacancy?.(`${sourceId}:${id}`);
        let description = known?.description;
        let location = known?.location;
        let publishedAt = known?.publishedAt;
        let employmentType: string | undefined;
        if ((!known || known.description.trim() === known.title.trim()) && detailBudget > 0) {
          detailBudget -= 1;
          try {
            await client.pause(delay);
            const detailHtml = await client.getText(publicUrl.toString());
            const posting = readJsonLdPostings(detailHtml)[0];
            if (!posting?.title) throw new Error('hireclick: JobPosting detail missing');
            description = posting.description || posting.title;
            location = posting.location || location;
            publishedAt = posting.datePosted ? fromLooseDate(posting.datePosted) : publishedAt;
            employmentType = hireclickEmploymentType(detailHtml);
          } catch {
            partial = true;
          }
        }
        rows.push({
          externalId: id,
          title,
          company: entry.company,
          location,
          remote: REMOTE_RE.test(location ?? ''),
          description,
          employmentType,
          url: publicUrl.toString(),
          publishedAt,
        });
      }
      if (listing.JobList.length > 0 && rows.length === 0) throw new Error('hireclick: no usable posting rows');
      return { rows, partial };
    },
  );
}

function hireclickEmploymentType(html: string): string | undefined {
  const raw = /"employmentType"\s*:\s*(\[[^\]]*\]|"[^"]+")/i.exec(html)?.[1] ?? '';
  const token = raw.replaceAll('[', '').replaceAll(']', '').replaceAll('"', '').replaceAll("'", '').split(',')[0]?.trim().toLowerCase();
  if (!token) return undefined;
  if (/intern/.test(token)) return 'internship';
  if (/part/.test(token)) return 'part_time';
  if (/contract|temporary|temp/.test(token)) return 'contract';
  if (/full/.test(token)) return 'full_time';
  return undefined;
}

interface OorwinListing {
  readonly id: string;
  readonly title: string;
  readonly company: string;
  readonly jobType: string;
  readonly city: string;
  readonly state: string;
  readonly country: string;
  readonly remoteStatus: string;
  readonly experienceRange: string;
  readonly publishedOn: string;
}

function oorwinFeed(entry: AtsBoardEntry): FreehireFeed {
  const board = entry.board.trim().toLowerCase();
  const api = 'https://api.oorwin.ai/api/v2/careers/';
  return feed(
    {
      id: atsFeedId(entry),
      name: `${entry.company} (Oorwin)`,
      company: entry.company,
      market: 'Международный',
      homeUrl: `https://${board}.oorwin.com/careers/`,
    },
    async (client, delay, sourceId, getKnownVacancy) => {
      if (!/^[a-z0-9][a-z0-9-]*$/.test(board)) throw new Error('oorwin: invalid tenant slug');
      const pageSize = 5_000;
      const maxPages = 20;
      const maxDetails = 150;
      const listed: OorwinListing[] = [];
      const seen = new Set<string>();
      let total: number | undefined;
      let company = entry.company;
      let listingPartial = false;
      for (let page = 1; page <= maxPages; page += 1) {
        if (page > 1) await client.pause(delay);
        let payload: unknown;
        try {
          payload = await client.getJson(api + 'getJobList', {
            method: 'POST',
            body: { sub_domain: board, limit: pageSize, page, list_type: 1, order: 'cp_published_on', sort: 'desc' },
          });
        } catch (error) {
          if (page === 1) throw error;
          listingPartial = true;
          break;
        }
        const root = record(payload);
        if (Number(root.success) !== 1) throw new Error(`oorwin: listing page ${page} was not successful`);
        const outer = record(root.data);
        const details = record(outer.list_details);
        const pageTotal = numeric(details.total);
        const rows = asArray(details.data);
        if (pageTotal === undefined || !rows) throw new Error(`oorwin: listing page ${page} omitted total or rows`);
        if (total === undefined) total = pageTotal;
        else if (pageTotal !== total) throw new Error('oorwin: listing total changed during pagination');
        const otherInfo = record(details.other_info);
        const companyDetails = record(otherInfo.company_details);
        company = text(companyDetails.display_name).trim() || company;
        for (const raw of rows) {
          const item = record(raw);
          const id = text(item.computed_sha1_job_id).trim();
          const title = text(item.title).trim();
          if (!/^[a-f0-9]{40}$/i.test(id) || !title) {
            listingPartial = true;
            continue;
          }
          if (seen.has(id)) continue;
          seen.add(id);
          listed.push({
            id,
            title,
            company,
            jobType: text(item.job_type),
            city: text(item.city),
            state: text(item.state_format_name),
            country: text(item.country_format_name),
            remoteStatus: text(item.remote_status),
            experienceRange: text(item.experience_range),
            publishedOn: text(item.cp_published_on),
          });
        }
        if (listed.length >= total) break;
        if (rows.length === 0) throw new Error(`oorwin: read ${listed.length} of ${total} listed postings`);
        if (page === maxPages) throw new Error(`oorwin: page ceiling reached before total ${total}`);
      }
      if (total === undefined) throw new Error('oorwin: listing total missing');
      if (!listingPartial && listed.length !== total) throw new Error(`oorwin: read ${listed.length} of ${total} listed postings`);
      const rows: Row[] = [];
      let detailBudget = maxDetails;
      let partial = listingPartial;
      for (const item of listed) {
        const externalId = item.id;
        const known = getKnownVacancy?.(`${sourceId}:${externalId}`);
        let description = known?.description;
        let title = item.title;
        if ((!known || known.description.trim() === known.title.trim()) && detailBudget > 0) {
          detailBudget -= 1;
          try {
            const response = record(await client.getJson(api + 'job_view', {
              method: 'POST', body: { sub_domain: board, job_id: externalId },
            }));
            if (Number(response.success) !== 1) {
              partial = true;
            } else {
              const outer = record(response.data);
              const detail = record(outer.job_details);
              if (text(detail.computed_sha1_job_id) !== externalId) partial = true;
              else {
                description = text(detail.job_description) || description;
                title = text(detail.title).trim() || title;
              }
            }
          } catch {
            partial = true;
          }
        }
        const place = [item.city || item.state, item.country].filter(Boolean).join(', ');
        rows.push({
          externalId,
          title,
          company: item.company,
          location: place,
          remote: item.remoteStatus.trim().toLowerCase() === 'remote',
          description,
          employmentType: oorwinEmploymentType(item.jobType),
          url: `https://${board}.oorwin.com/careers/index.html#/job/details/${encodeURIComponent(externalId)}`,
          publishedAt: item.publishedOn ? fromLooseDate(item.publishedOn) : undefined,
        });
      }
      return { rows, partial };
    },
  );
}

function oorwinEmploymentType(value: string): string | undefined {
  switch (value.trim().toLowerCase()) {
    case 'contractual':
    case 'contract':
    case 'c2h':
      return 'contract';
    case 'full time':
    case 'full-time':
      return 'full_time';
    case 'part time':
    case 'part-time':
      return 'part_time';
    case 'internship':
    case 'intern':
      return 'internship';
    default:
      return undefined;
  }
}

interface HumanBitListing {
  readonly id: string;
  readonly org_name: string;
}

interface HumanBitPosting {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly location: string;
  readonly employment_type: readonly string[];
  readonly remote: boolean;
  readonly skills: readonly string[];
  readonly created_at: string;
}

function humanbitFeed(entry: AtsBoardEntry): FreehireFeed {
  const board = entry.board.trim().toLowerCase();
  return feed(
    {
      id: atsFeedId(entry),
      name: `${entry.company} (HumanBit)`,
      company: entry.company,
      market: 'Международный',
      homeUrl: `https://jobs.humanbit.ai/${encodeURIComponent(board)}`,
    },
    async (client, _delay, sourceId, getKnownVacancy) => {
      if (!/^[a-z0-9][a-z0-9-]*$/.test(board)) throw new Error('humanbit: invalid tenant slug');
      const listingHtml = await client.getText(`https://jobs.humanbit.ai/${encodeURIComponent(board)}`);
      const flight = nextFlight(listingHtml, 'humanbit');
      const rawJobs = flightSlice(flight, '"jobs":', '[');
      if (!rawJobs) throw new Error('humanbit: listing jobs array is missing');
      let payload: unknown;
      try {
        payload = JSON.parse(rawJobs) as unknown;
      } catch {
        throw new Error('humanbit: listing jobs array is unreadable');
      }
      if (!Array.isArray(payload)) throw new Error('humanbit: listing jobs is not an array');
      if (payload.length > 50_000) throw new Error('humanbit: listing exceeds safety limit');
      const listing = payload.map((item) => record(item) as unknown as HumanBitListing);
      const company = text(listing.find((item) => text(item.org_name).trim())?.org_name).trim() || entry.company;
      const rows: Row[] = [];
      let partial = false;
      let detailBudget = 50;
      for (const item of listing) {
        const id = text(item.id).trim();
        if (!id) {
          partial = true;
          continue;
        }
        const url = `https://jobs.humanbit.ai/${encodeURIComponent(board)}/jobs/${encodeURIComponent(id)}`;
        const known = getKnownVacancy?.(`${sourceId}:${id}`);
        if (known && known.description.trim() !== known.title.trim()) {
          rows.push({ externalId: id, title: known.title, company, url, description: known.description });
          continue;
        }
        if (detailBudget === 0) {
          partial = true;
          continue;
        }
        detailBudget -= 1;
        try {
          const detailHtml = await client.getText(url);
          const detailFlight = nextFlight(detailHtml, 'humanbit');
          const rawJob = flightSlice(detailFlight, '"job":{"id"', '{');
          if (!rawJob) {
            partial = true;
            continue;
          }
          let parsed: unknown;
          try {
            parsed = JSON.parse(rawJob) as unknown;
          } catch {
            partial = true;
            continue;
          }
          const job = record(parsed) as unknown as HumanBitPosting;
          if (text(job.id) !== id || !text(job.title).trim()) {
            partial = true;
            continue;
          }
          let description = text(job.description);
          if (description.startsWith('$')) description = nextFlightTextRows(detailFlight).get(description.slice(1)) ?? '';
          rows.push({
            externalId: id,
            title: text(job.title).trim(),
            company,
            location: text(job.location),
            remote: job.remote === true || REMOTE_RE.test(`${job.title} ${job.location}`),
            description: description || text(job.title),
            skills: Array.isArray(job.skills) ? job.skills.map(text).filter(Boolean) : [],
            employmentType: humanbitEmploymentType(Array.isArray(job.employment_type) ? job.employment_type : []),
            url,
          publishedAt: text(job.created_at) ? fromIso(text(job.created_at)) : undefined,
          });
        } catch {
          partial = true;
        }
      }
      if (listing.length > 0 && rows.length === 0) throw new Error('humanbit: listing produced no usable jobs');
      return { rows, partial };
    },
  );
}

function humanbitEmploymentType(values: readonly string[]): string | undefined {
  for (const value of values) {
    switch (value.trim().toLowerCase()) {
      case 'full-time':
      case 'full_time':
      case 'fulltime':
        return 'full_time';
      case 'part-time':
      case 'part_time':
      case 'parttime':
        return 'part_time';
      case 'contract':
      case 'contractor':
      case 'temporary':
      case 'freelance':
        return 'contract';
      case 'internship':
      case 'intern':
        return 'internship';
    }
  }
  return undefined;
}

interface ScalisPosting {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly descriptionHtml: string;
  readonly employment: string;
  readonly workplace: string;
  readonly skills: readonly string[];
  readonly locations: readonly { readonly city: string; readonly country: string }[];
  readonly createdAt: string;
}

function scalisFeed(entry: AtsBoardEntry): FreehireFeed {
  const board = entry.board.trim().toLowerCase();
  return feed(
    {
      id: atsFeedId(entry),
      name: `${entry.company} (Scalis)`,
      company: entry.company,
      market: 'Международный',
      homeUrl: `https://${encodeURIComponent(board)}.scalis.ai/jobs`,
    },
    async (client, delay) => {
      if (!/^[a-z0-9][a-z0-9-]*$/.test(board)) throw new Error('scalis: invalid tenant slug');
      const rows: Row[] = [];
      let referenceCount = 0;
      let resolvedCount = 0;
      for (let page = 1; page <= 500; page += 1) {
        if (page > 1) await client.pause(delay);
        const url = `https://${board}.scalis.ai/jobs?page=${page}&limit=10&sortBy=SORT_BEST_MATCH`;
        const html = await client.getText(url);
        const flight = nextFlight(html, 'scalis');
        const rawData = flightSlice(flight, '"initialData":{"results"', '{');
        if (!rawData) throw new Error(`scalis: page ${page} initialData is missing`);
        let parsed: unknown;
        try {
          parsed = JSON.parse(rawData) as unknown;
        } catch {
          throw new Error(`scalis: page ${page} initialData is unreadable`);
        }
        const data = record(parsed);
        if (!Array.isArray(data.results)) throw new Error(`scalis: page ${page} results are missing`);
        if (data.results.length === 0) {
          if (referenceCount > 0 && resolvedCount === 0) throw new Error('scalis: no description references resolved');
          return { rows, partial: false };
        }
        const textRows = nextFlightTextRows(flight);
        for (const raw of data.results) {
          const posting = record(raw) as unknown as ScalisPosting;
          const id = text(posting.id).trim();
          const title = text(posting.title).trim();
          if (!id || !title) continue;
          let description = '';
          let hadReference = false;
          for (const value of [text(posting.descriptionHtml), text(posting.description)]) {
            if (!value) continue;
            if (!value.startsWith('$')) {
              description = value;
              break;
            }
            hadReference = true;
            referenceCount += 1;
            description = textRows.get(value.slice(1)) ?? '';
            if (description) {
              resolvedCount += 1;
              break;
            }
          }
          const locations = Array.isArray(posting.locations)
            ? posting.locations.map((loc) => [text(loc.city), text(loc.country)].filter(Boolean).join(', ')).filter(Boolean)
            : [];
          const workplace = text(posting.workplace).toLowerCase();
          rows.push({
            externalId: id,
            title,
            company: entry.company,
            location: locations.join('; '),
            remote: workplace === 'remote' || REMOTE_RE.test(`${title} ${locations.join(' ')}`),
            description: description || title,
            skills: Array.isArray(posting.skills) ? posting.skills.map(text).filter(Boolean) : [],
            employmentType: scalisEmploymentType(text(posting.employment)),
            url: `https://${board}.scalis.ai/job/${encodeURIComponent(id)}`,
            publishedAt: text(posting.createdAt) ? fromIso(text(posting.createdAt)) : undefined,
          });
          if (hadReference && !description) {
            // The posting itself remains usable; a following page or a later poll may still
            // resolve another reference, so only fail if the whole board resolves none.
          }
        }
        if (page === 500) throw new Error('scalis: page safety ceiling reached');
      }
      throw new Error('scalis: page walk did not terminate');
    },
  );
}

function scalisEmploymentType(value: string): string | undefined {
  switch (value.trim().toLowerCase()) {
    case 'full-time':
    case 'full_time':
      return 'full_time';
    case 'part-time':
    case 'part_time':
      return 'part_time';
    case 'contract':
    case 'contractor':
    case 'freelance':
    case 'temporary':
      return 'contract';
    case 'internship':
      return 'internship';
    default:
      return undefined;
  }
}

interface HtmlAnchor {
  readonly href: string;
  readonly text: string;
  readonly className: string;
  readonly innerHtml: string;
}

function htmlAttr(opening: string, name: string): string {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`\\b${escaped}\\s*=\\s*(["'])(.*?)\\1`, 'i').exec(opening);
  return (match?.[2] ?? '').replace(/&amp;/gi, '&').trim();
}

function htmlAnchors(html: string): HtmlAnchor[] {
  const out: HtmlAnchor[] = [];
  for (const match of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi)) {
    const opening = `<a${match[1] ?? ''}>`;
    const href = htmlAttr(opening, 'href');
    if (!href) continue;
    out.push({
      href,
      text: htmlToFeedText(match[2] ?? '').trim(),
      className: htmlAttr(opening, 'class'),
      innerHtml: match[2] ?? '',
    });
  }
  return out;
}

function innerHtmlForOpening(html: string, opening: RegExpExecArray): string | undefined {
  const tag = opening[1]?.toLowerCase();
  if (!tag) return undefined;
  const start = opening.index + opening[0].length;
  const tags = new RegExp(`<\\/?${tag}\\b[^>]*>`, 'gi');
  tags.lastIndex = start;
  let depth = 1;
  let match: RegExpExecArray | null;
  while ((match = tags.exec(html))) {
    if (/^<\//.test(match[0])) depth -= 1;
    else if (!/\/>$/.test(match[0])) depth += 1;
    if (depth === 0) return html.slice(start, match.index);
  }
  return undefined;
}

function elementHtmlById(html: string, id: string): string | undefined {
  const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const opening = new RegExp(`<([a-z][a-z0-9:-]*)\\b(?=[^>]*\\bid=["']${escaped}["'])[^>]*>`, 'i').exec(html);
  return opening ? innerHtmlForOpening(html, opening) : undefined;
}

function elementAttributeById(html: string, id: string, attribute: string): string {
  const escapedId = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const opening = new RegExp(`<([a-z][a-z0-9:-]*)\\b(?=[^>]*\\bid=["']${escapedId}["'])[^>]*>`, 'i').exec(html);
  return opening ? htmlAttr(opening[0], attribute) : '';
}

function elementHtmlByClass(html: string, className: string): string | undefined {
  const escaped = className.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const opening = new RegExp(`<([a-z][a-z0-9:-]*)\\b(?=[^>]*\\bclass=["'][^"']*(?:^|\\s)${escaped}(?:\\s|$)[^"']*["'])[^>]*>`, 'i').exec(html);
  return opening ? innerHtmlForOpening(html, opening) : undefined;
}

function elementOpeningByClass(html: string, className: string): RegExpExecArray | null {
  const escaped = className.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`<([a-z][a-z0-9:-]*)\\b(?=[^>]*\\bclass=["'][^"']*(?:^|\\s)${escaped}(?:\\s|$)[^"']*["'])[^>]*>`, 'i').exec(html);
}

function metaContent(html: string, property: string): string {
  const escaped = property.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const tags = html.match(/<meta\b[^>]*>/gi) ?? [];
  for (const tag of tags) {
    if (!new RegExp(`\\b(?:property|name)=["']${escaped}["']`, 'i').test(tag)) continue;
    return htmlAttr(tag, 'content');
  }
  return '';
}

function firstElementTag(html: string, tag: string): string | undefined {
  const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const opening = new RegExp(`<(${escaped})\\b[^>]*>`, 'i').exec(html);
  return opening ? innerHtmlForOpening(html, opening) : undefined;
}

function mapLimit<T, U>(values: readonly T[], limit: number, work: (value: T) => Promise<U>): Promise<U[]> {
  const output = new Array<U>(values.length);
  let next = 0;
  return Promise.all(Array.from({ length: Math.min(Math.max(1, limit), values.length) }, async () => {
    while (true) {
      const index = next;
      next += 1;
      if (index >= values.length) return;
      output[index] = await work(values[index]!);
    }
  })).then(() => output);
}

function northstoneFeed(entry: AtsBoardEntry): FreehireFeed {
  const [host = '', section = ''] = entry.board.trim().replace(/^\/+|\/+$/g, '').split('/');
  return feed(
    {
      id: atsFeedId(entry),
      name: `${entry.company} (Northstone)`,
      company: entry.company,
      market: 'Международный',
      homeUrl: `https://${host}/${section}/`,
    },
    async (client) => {
      if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(host) || !/^[a-z0-9-]+$/i.test(section)) {
        throw new Error('northstone: board must be <host>/<section>');
      }
      const base = new URL(`https://${host}/${section}/`);
      const listing = await client.getText(base.toString());
      const urls = new Map<string, string>();
      const pattern = new RegExp(`^/${section}/[^/?#]+/?$`, 'i');
      for (const anchor of htmlAnchors(listing)) {
        try {
          const url = new URL(anchor.href, base);
          if (url.protocol !== 'https:' || url.hostname.toLowerCase() !== host.toLowerCase() || !pattern.test(url.pathname)) continue;
          if (!url.pathname.endsWith('/')) url.pathname += '/';
          urls.set(url.toString(), anchor.text);
        } catch {
          continue;
        }
      }
      if (urls.size === 0) throw new Error('northstone: listing contained no posting links');
      const rows = await mapLimit([...urls.entries()], 4, async ([url, listingTitle]): Promise<Row | undefined> => {
        const html = await client.getText(url);
        const posting = readJsonLdPostings(html)[0];
        if (!posting?.identifier) return undefined;
        return {
          externalId: posting.identifier,
          title: posting.title || listingTitle,
          company: posting.company || entry.company,
          location: posting.location,
          remote: posting.remote || REMOTE_RE.test(posting.location),
          description: posting.description,
          employmentType: inploiEmploymentType(posting.employmentType ?? ''),
          url,
          publishedAt: posting.datePosted ? fromLooseDate(posting.datePosted) : undefined,
        };
      });
      const usable = rows.filter((row): row is Row => Boolean(row?.externalId && row.title));
      if (usable.length === 0) throw new Error('northstone: posting details contained no native identities');
      return { rows: usable, partial: usable.length !== urls.size };
    },
  );
}

function rapydFeed(entry: AtsBoardEntry): FreehireFeed {
  const board = entry.board.trim().toLowerCase();
  return feed(
    {
      id: atsFeedId(entry),
      name: `${entry.company} Careers (Rapyd)`,
      company: entry.company,
      market: 'Международный',
      homeUrl: `https://${board}/company/careers-search/`,
    },
    async (client, delay, sourceId, getKnownVacancy) => {
      if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(board)) throw new Error('rapyd: invalid career-site host');
      const base = new URL(`https://${board}/`);
      const listing = await client.getText(`https://${board}/company/careers-search/`);
      const found = new Map<string, string>();
      for (const anchor of htmlAnchors(listing)) {
        const href = anchor.href.replace(/&amp;/gi, '&');
        const id = /\/company\/careers\/positions\/([^/?#]+)/i.exec(href)?.[1];
        if (!id) continue;
        try {
          const url = new URL(href, base);
          if (url.protocol === 'https:' && url.hostname.toLowerCase() === board) found.set(id, url.toString());
        } catch {
          continue;
        }
      }
      if (found.size === 0) throw new Error('rapyd: career listing contained no position links');
      let detailBudget = 25;
      let partial = false;
      const rows: Row[] = [];
      for (const [id, url] of found) {
        const known = getKnownVacancy?.(`${sourceId}:${id}`);
        let title = known?.title ?? '';
        let location = known?.location;
        let description = known?.description;
        if ((!known || known.description.trim() === known.title.trim()) && detailBudget > 0) {
          detailBudget -= 1;
          try {
            await client.pause(delay);
            const html = await client.getText(url);
            title = htmlToFeedText(firstElementTag(html, 'h1') ?? '').trim();
            location = htmlToFeedText(elementHtmlByClass(html, 'country-term') ?? '').trim() || location;
            description = htmlToFeedText(elementHtmlByClass(html, 'single-career-position__main') ?? '').trim() || description;
          } catch {
            partial = true;
          }
        } else if (!known) {
          partial = true;
        }
        if (!title) {
          partial = true;
          continue;
        }
        rows.push({ externalId: id, title, company: entry.company, location, remote: REMOTE_RE.test(location ?? ''), description, url });
      }
      if (rows.length === 0) throw new Error('rapyd: no usable positions were read');
      return { rows, partial };
    },
  );
}

function selfrecruitFeed(entry: AtsBoardEntry): FreehireFeed {
  const board = entry.board.trim().toLowerCase();
  return feed(
    {
      id: atsFeedId(entry),
      name: `${entry.company} (SelfRecruit)`,
      company: entry.company,
      market: 'Грузия',
      homeUrl: `https://${board}.selfrecruit.ge/`,
    },
    async (client, delay, sourceId, getKnownVacancy) => {
      if (!/^[a-z0-9][a-z0-9-]*$/.test(board)) throw new Error('selfrecruit: invalid tenant slug');
      const origin = `https://${board}.selfrecruit.ge`;
      const idPattern = /^\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:$|[/?#])/i;
      const urls = new Map<string, { url: string; title: string }>();
      let listingMarker = false;
      for (let page = 0; page < 100; page += 1) {
        if (page > 0) await client.pause(delay);
        const offset = page * 10;
        const html = await client.getText(`${origin}/vacancies/${offset}`);
        if (/vacanc|career/i.test(html)) listingMarker = true;
        let added = 0;
        for (const anchor of htmlAnchors(html)) {
          try {
            const url = new URL(anchor.href, origin);
            if (url.protocol !== 'https:' || url.hostname.toLowerCase() !== `${board}.selfrecruit.ge`) continue;
            const id = idPattern.exec(url.pathname)?.[1];
            if (!id || urls.has(id)) continue;
            urls.set(id, { url: url.toString(), title: anchor.text });
            added += 1;
          } catch {
            continue;
          }
        }
        if (added === 0) {
          if (page === 0 && !listingMarker) throw new Error('selfrecruit: first page did not identify a vacancy listing');
          return selfrecruitRows(client, delay, origin, entry.company, sourceId, urls, getKnownVacancy);
        }
        if (page === 99) throw new Error('selfrecruit: listing exceeded page limit');
      }
      throw new Error('selfrecruit: listing did not terminate');
    },
  );
}

async function selfrecruitRows(
  client: import('./feedClient').FeedClient,
  delay: number,
  origin: string,
  company: string,
  sourceId: string,
  urls: ReadonlyMap<string, { url: string; title: string }>,
  getKnownVacancy?: (id: string) => import('../../domain/unifiedVacancy').UnifiedVacancy | undefined,
): Promise<{ rows: Row[]; partial: boolean }> {
  let detailBudget = 50;
  const rows: Row[] = [];
  let partial = false;
  for (const [id, listing] of urls) {
    const url = listing.url;
    const known = getKnownVacancy?.(`${sourceId}:${id}`);
    let title = listing.title || known?.title || '';
    let description = known?.description;
    if ((!known || known.description.trim() === known.title.trim()) && detailBudget > 0) {
      detailBudget -= 1;
      try {
        await client.pause(delay);
        const html = await client.getText(url);
        title = htmlToFeedText(elementHtmlByClass(html, 'vacancy_title_inner') ?? '').trim();
        description = htmlToFeedText(elementHtmlByClass(html, 'pub_vac_text_detail') ?? '').trim() || description;
      } catch {
        partial = true;
      }
    } else if (!known) {
      partial = true;
    }
    if (!title) {
      partial = true;
      continue;
    }
    rows.push({ externalId: id, title, company, description, remote: REMOTE_RE.test(title), url: new URL(url, origin).toString() });
  }
  if (urls.size > 0 && rows.length === 0) throw new Error('selfrecruit: no posting details could be read');
  return { rows, partial };
}

function hrsmartFeed(entry: AtsBoardEntry): FreehireFeed {
  const board = entry.board.trim().toLowerCase();
  return feed({
    id: atsFeedId(entry), name: `${entry.company} (HRSmart)`, company: entry.company,
    market: 'Международный', homeUrl: `https://${board}/hrsmart/ats/JobSearch/viewAll`,
  }, async (client, delay, sourceId, getKnownVacancy) => {
    if (!/^[a-z0-9][a-z0-9.-]*\.hrdepartment\.com$/i.test(board) || board.includes('..')) {
      throw new Error('hrsmart: invalid tenant host');
    }
    const base = `https://${board}`;
    const visited = new Set<string>();
    const listed = new Map<string, { url: string; title: string }>();
    let total: number | undefined;
    let next = `${base}/hrsmart/ats/JobSearch/viewAll`;
    for (let page = 0; page < 100; page += 1) {
      if (visited.has(next)) throw new Error('hrsmart: repeated listing page');
      visited.add(next);
      if (page > 0) await client.pause(delay);
      const html = await client.getText(next);
      const table = elementHtmlById(html, 'jobSearchResultsGrid_table');
      if (table === undefined) throw new Error('hrsmart: results table missing');
      const count = /Displaying\s+[0-9,]+\s*-\s*[0-9,]+\s+of\s+([0-9,]+)/i.exec(htmlToFeedText(html))?.[1];
      const pageTotal = count ? Number(count.replace(/,/g, '')) : Number.NaN;
      if (!Number.isSafeInteger(pageTotal) || pageTotal < 0) throw new Error('hrsmart: listing total missing');
      if (total === undefined) total = pageTotal;
      else if (total !== pageTotal) throw new Error('hrsmart: listing total changed during pagination');
      for (const anchor of htmlAnchors(table)) {
        try {
          const url = new URL(anchor.href, next);
          const id = /^\/hrsmart\/ats\/Posting\/view\/([0-9]+)(?:\/.*)?$/i.exec(url.pathname)?.[1];
          if (url.protocol === 'https:' && url.hostname.toLowerCase() === board && id) {
            listed.set(id, { url: `${base}/hrsmart/ats/Posting/view/${id}`, title: anchor.text });
          }
        } catch { continue; }
      }
      const control = elementOpeningByClass(html, 'paginateNext_div');
      if (!control) throw new Error('hrsmart: pagination control missing');
      const controlBody = innerHtmlForOpening(html, control) ?? '';
      if (/\bdisabled\b/i.test(htmlAttr(control[0], 'class'))) {
        if (listed.size !== total) throw new Error(`hrsmart: listed ${listed.size} of ${total} postings`);
        break;
      }
      const href = htmlAnchors(controlBody)[0]?.href;
      if (!href) throw new Error('hrsmart: next page link missing');
      const url = new URL(href, next);
      if (url.protocol !== 'https:' || url.hostname.toLowerCase() !== board || !url.pathname.startsWith('/hrsmart/ats/JobSearch/viewAll/')) {
        throw new Error('hrsmart: next page leaves the verified tenant route');
      }
      next = url.toString();
      if (page === 99) throw new Error('hrsmart: listing exceeded page limit');
    }
    if (total === undefined || listed.size !== total) throw new Error('hrsmart: listing did not reach its stated total');
    const rows: Row[] = [];
    let partial = false;
    let budget = 25;
    for (const [id, item] of listed) {
      const known = getKnownVacancy?.(`${sourceId}:${id}`);
      let title = item.title || known?.title || '';
      let location = known?.location;
      let description = known?.description;
      if ((!known || known.description.trim() === known.title.trim()) && budget > 0) {
        budget -= 1;
        try {
          await client.pause(delay);
          const html = await client.getText(item.url);
          const titleHtml = elementHtmlById(html, 'job_details_ats_requisition_title');
          const descriptionHtml = elementHtmlById(html, 'job_details_ats_requisition_description');
          const detailTitle = htmlToFeedText(titleHtml ?? '').trim();
          if (!detailTitle || !htmlToFeedText(descriptionHtml ?? '').trim()) partial = true;
          else {
            title = detailTitle;
            description = descriptionHtml;
            location = htmlToFeedText(elementHtmlById(html, 'job_details_hua_location_id') ?? '').trim() || location;
          }
        } catch { partial = true; }
      } else if (!known) partial = true;
      if (!title) { partial = true; continue; }
      rows.push({ externalId: id, title, company: entry.company, location, description,
        remote: REMOTE_RE.test(location ?? ''), url: item.url });
    }
    return { rows, partial };
  });
}

function ismartRecruitExternalId(rawUrl: string): string {
  try {
    const token = new URL(rawUrl).searchParams.get('x') ?? '';
    if (!token.startsWith('E7p') || !token.endsWith('Q9e')) return '';
    let encoded = token.slice(3, -3).replace(/-/g, '+').replace(/_/g, '/');
    encoded += '='.repeat((4 - encoded.length % 4) % 4);
    const payload = Buffer.from(encoded, 'base64').toString('utf8');
    return /_(\d+)_W_/i.exec(payload)?.[1] ?? '';
  } catch {
    return '';
  }
}

function ismartRecruitFeed(entry: AtsBoardEntry): FreehireFeed {
  const board = entry.board.trim();
  const tenantId = `E7p${Buffer.from(board).toString('base64').replace(/=+$/g, '')}Q9e`;
  const query = new URLSearchParams({ tenantId, view: 'grid', col: '2', lang: 'en' });
  const listingUrl = `https://app.ismartrecruit.com/openJobWebsite?${query}`;
  return feed({
    id: atsFeedId(entry), name: `${entry.company} (iSmartRecruit)`, company: entry.company,
    market: 'Международный', homeUrl: listingUrl,
  }, async (client, _delay, sourceId, getKnownVacancy) => {
    if (!/^[a-z0-9.-]+_[a-z0-9._-]+$/i.test(board)) throw new Error('ismartrecruit: invalid tenant key');
    const html = await client.getText(listingUrl);
    const cards = htmlAnchors(html).filter((anchor) => anchor.className.split(/\s+/).includes('jobListing_Data'));
    if (cards.length === 0) throw new Error('ismartrecruit: public job listing cards are missing');
    if (cards.length > 50_000) throw new Error('ismartrecruit: listing exceeds safety limit');
    const rows: Row[] = [];
    let partial = false;
    let budget = 25;
    const seen = new Set<string>();
    for (const card of cards) {
      try {
        const url = new URL(card.href, 'https://app.ismartrecruit.com');
        if (url.protocol !== 'https:' || url.hostname.toLowerCase() !== 'app.ismartrecruit.com') {
          partial = true;
          continue;
        }
        const id = ismartRecruitExternalId(url.toString());
        if (!id || seen.has(id)) {
          if (!id) partial = true;
          continue;
        }
        seen.add(id);
        let title = htmlToFeedText(elementHtmlByClass(card.innerHtml, 'ui-panel-title') ?? card.text).trim();
        const location = htmlToFeedText(elementHtmlByClass(card.innerHtml, 'ui-panelgrid-cell') ?? '').trim();
        const known = getKnownVacancy?.(`${sourceId}:${id}`);
        let description = known?.description;
        if ((!known || known.description.trim() === known.title.trim()) && budget > 0) {
          budget -= 1;
          try {
            const detail = await client.getText(url.toString());
            description = metaContent(detail, 'og:description') || description;
            title ||= htmlToFeedText(metaContent(detail, 'og:title')).trim();
          } catch {
            partial = true;
          }
        } else if (!known) partial = true;
        if (!title) {
          partial = true;
          continue;
        }
        rows.push({ externalId: id, title, company: entry.company, location, description,
          remote: REMOTE_RE.test(location), url: url.toString() });
      } catch {
        partial = true;
      }
    }
    return { rows, partial };
  });
}

function huntflowFeed(entry: AtsBoardEntry): FreehireFeed {
  const board = entry.board.trim().toLowerCase();
  const host = `https://${board}.huntflow.io`;
  return feed({
    id: atsFeedId(entry), name: `${entry.company} (Huntflow)`, company: entry.company,
    market: 'Международный', homeUrl: `${host}/`,
  }, async (client, delay, sourceId, getKnownVacancy) => {
    const tenantLabels = board.split('.');
    if (!tenantLabels.every((label) => /^[a-z0-9](?:[a-z0-9_-]*[a-z0-9_])?$/i.test(label)))
      throw new Error('huntflow: invalid tenant slug');
    const raw = await client.getJson(`${host}/_payload.json`);
    const payload = unflattenNuxtPayload(raw, 'huntflow');
    const data = record(record(payload).data);
    const vacancies = record(data.vacancies);
    if (!Array.isArray(vacancies.items)) throw new Error('huntflow: vacancy listing missing');
    if (vacancies.items.length > 50_000) throw new Error('huntflow: listing exceeds safety limit');
    const rows: Row[] = [];
    let partial = false;
    let budget = 25;
    for (const rawItem of vacancies.items) {
      const item = record(rawItem);
      if (item.archived_at !== null && item.archived_at !== undefined) continue;
      const id = text(item.id).trim();
      const slug = text(item.slug).trim();
      const title = text(item.position).trim();
      if (!id || !slug || !title) {
        partial = true;
        continue;
      }
      const externalId = id;
      const publicUrl = `${host}/vacancy/${encodeURIComponent(slug)}`;
      const known = getKnownVacancy?.(`${sourceId}:${externalId}`);
      let description = known?.description;
      let location = known?.location;
      if ((!known || known.description.trim() === known.title.trim()) && budget > 0) {
        budget -= 1;
        try {
          await client.pause(delay);
          const detailPayload = unflattenNuxtPayload(
            await client.getJson(`${host}/vacancy/${encodeURIComponent(slug)}/_payload.json`),
            'huntflow',
          );
          const detail = findDeepRecord(detailPayload, (value) => 'body' in value && 'position' in value);
          if (!detail) {
            partial = true;
          } else {
            const body = [text(detail.intro), text(detail.body), text(detail.requirements), text(detail.conditions)].join('');
            const money = text(detail.money).trim();
            description = (money ? `${money}\n` : '') + body;
            location = text(detail.city) || location;
          }
        } catch {
          partial = true;
        }
      } else if (!known) partial = true;
      rows.push({
        externalId,
        title: known?.title || title,
        company: entry.company,
        location,
        remote: REMOTE_RE.test(location ?? ''),
        description,
        url: publicUrl,
      });
    }
    return { rows, partial };
  });
}

function interviewebFeed(entry: AtsBoardEntry): FreehireFeed {
  const host = entry.board.trim().toLowerCase();
  const origin = `https://${host}`;
  return feed({
    id: atsFeedId(entry), name: `${entry.company} (Intervieweb)`, company: entry.company,
    market: 'Италия и Европа', homeUrl: `${origin}/en/career`,
  }, async (client, delay, sourceId, getKnownVacancy) => {
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(host)) throw new Error('intervieweb: invalid careers host');
    const root = await client.getText(`${origin}/en/career`);
    const first = interviewebLinks(root, origin);
    const pageText = htmlToFeedText(root);
    const pageCountValue = /Page\s+\d+\s+of\s+(\d+)/i.exec(pageText)?.[1];
    const pageCount = pageCountValue ? Number(pageCountValue) : 1;
    if (!Number.isSafeInteger(pageCount) || pageCount < 1 || pageCount > 200) {
      throw new Error('intervieweb: listing page count is invalid');
    }
    const links = new Map(first.map((item) => [item.id, item]));
    if (pageCount > 1) {
      const rawEndpoint = elementAttributeById(root, 'url-for-announces', 'value');
      const section = /'section'\s*:\s*'([^']+)'/.exec(root)?.[1] ?? '';
      if (!rawEndpoint || !section) throw new Error('intervieweb: multi-page listing has no endpoint or section key');
      const endpoint = new URL(rawEndpoint, origin);
      if (endpoint.protocol !== 'https:' || endpoint.hostname.toLowerCase() !== host) {
        throw new Error('intervieweb: pager endpoint leaves the tenant host');
      }
      for (let page = 2; page <= pageCount; page += 1) {
        await client.pause(delay);
        const form = new URLSearchParams({ act1: 'vacancyListCareer', section, order: 'date', page: String(page) });
        const response = record(await client.getJson(endpoint.toString(), {
          method: 'POST',
          bodyText: form.toString(),
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
        }));
        if (response.success !== true || typeof response.data !== 'string') {
          throw new Error(`intervieweb: page ${page} response was incomplete`);
        }
        for (const item of interviewebLinks(response.data, origin)) links.set(item.id, item);
      }
    }
    if (links.size === 0 && !/no\s+(?:open\s+)?(?:jobs|vacancies|positions)|nessuna\s+(?:posizione|offerta)/i.test(pageText)) {
      throw new Error('intervieweb: listing contained neither jobs nor a verified empty-state marker');
    }
    const rows: Row[] = [];
    let partial = false;
    let budget = 30;
    for (const item of links.values()) {
      const known = getKnownVacancy?.(`${sourceId}:${item.id}`);
      let title = item.title || known?.title || '';
      let location = known?.location;
      let description = known?.description;
      let publishedAt = known?.publishedAt;
      let employmentType = known?.employmentType;
      if ((!known || known.description.trim() === known.title.trim()) && budget > 0) {
        budget -= 1;
        try {
          await client.pause(delay);
          const html = await client.getText(item.url);
          const posting = readJsonLdPostings(html)[0];
          if (!posting?.title) partial = true;
          else {
            title = posting.title;
            location = posting.location || location;
            description = posting.description || description;
            publishedAt = posting.datePosted ? fromLooseDate(posting.datePosted) : publishedAt;
            employmentType = inploiEmploymentType(posting.employmentType ?? '') ?? employmentType;
          }
        } catch {
          partial = true;
        }
      } else if (!known) partial = true;
      if (!title) {
        partial = true;
        continue;
      }
      rows.push({ externalId: item.id, title, company: entry.company, location, description,
        remote: REMOTE_RE.test(location ?? ''), employmentType, url: item.url, publishedAt });
    }
    return { rows, partial };
  });
}

interface InterviewebLink { readonly id: string; readonly url: string; readonly title: string }
function interviewebLinks(html: string, origin: string): InterviewebLink[] {
  const base = new URL(origin);
  const result = new Map<string, InterviewebLink>();
  for (const anchor of htmlAnchors(html)) {
    const idFromPath = /\/jobs\/[^/?#]*-(\d+)\//i.exec(anchor.href)?.[1];
    if (!idFromPath) continue;
    try {
      const url = new URL(anchor.href, base);
      if (url.protocol !== 'https:' || url.hostname.toLowerCase() !== base.hostname.toLowerCase()) continue;
      result.set(idFromPath, { id: idFromPath, url: url.toString(), title: anchor.text });
    } catch {
      continue;
    }
  }
  return [...result.values()];
}

export function inploiCredentials(html: string): { key: string; segment: string } | undefined {
  const chunks = [...html.matchAll(/window\.__reactRouterContext\.streamController\.enqueue\(\s*("(?:[^"\\]|\\.)*")/g)];
  let credentials: { key: string; segment: string } | undefined;
  for (const match of chunks) {
    let encoded: unknown;
    let tableValue: unknown;
    try {
      encoded = JSON.parse(match[1] ?? '') as unknown;
      if (typeof encoded !== 'string') continue;
      tableValue = JSON.parse(encoded) as unknown;
    } catch {
      continue;
    }
    if (!Array.isArray(tableValue) || tableValue.length === 0) continue;
    const table = tableValue;
    const resolve = (value: unknown, visiting = new Set<number>(), depth = 0): unknown => {
      if (depth > 100) return undefined;
      if (typeof value === 'number' && Number.isInteger(value)) {
        const index = value;
        if (index < 0 || index >= table.length || visiting.has(index)) return undefined;
        const stored = table[index];
        if (typeof stored === 'number') return stored;
        visiting.add(index);
        const result = resolve(stored, visiting, depth + 1);
        visiting.delete(index);
        return result;
      }
      if (Array.isArray(value)) return value.map((child) => resolve(child, visiting, depth + 1));
      if (!value || typeof value !== 'object') return value;
      const object = value as Record<string, unknown>;
      const result: Record<string, unknown> = {};
      for (const [field, child] of Object.entries(object)) {
        if (!field.startsWith('_')) return undefined;
        const index = Number(field.slice(1));
        if (!Number.isInteger(index) || index < 0 || index >= table.length || typeof table[index] !== 'string') return undefined;
        result[table[index] as string] = resolve(child, visiting, depth + 1);
      }
      return result;
    };
    const root = resolve(table[0]) as Record<string, unknown> | undefined;
    const loaders = record(root?.loaderData);
    for (const loader of Object.values(loaders)) {
      const page = record(record(loader).page);
      const apiKey = text(record(page.sdk).apiKey);
      if (!/^pk_[A-Za-z0-9_-]{12,}$/.test(apiKey)) continue;
      let segment = '';
      let valid = true;
      const walk = (value: unknown): void => {
        if (Array.isArray(value)) {
          for (const item of value) walk(item);
          return;
        }
        if (!value || typeof value !== 'object') return;
        const object = record(value);
        if (object.key === 'segment_ids' && object['~slug'] === 'jobSearchFilter') {
          const candidate = text(object.defaultValue).trim();
          if (!/^[1-9][0-9]*$/.test(candidate) || (segment && segment !== candidate)) valid = false;
          else segment = candidate;
        }
        for (const child of Object.values(object)) walk(child);
      };
      walk(page.sections);
      if (!valid || !segment) continue;
      if (credentials && (credentials.key !== apiKey || credentials.segment !== segment)) return undefined;
      credentials = { key: apiKey, segment };
    }
  }
  return credentials;
}

interface InploiEnvelope {
  readonly data?: unknown;
  readonly pagination?: { readonly total?: unknown; readonly current_page?: unknown; readonly last_page?: unknown };
}

function inploiFeed(entry: AtsBoardEntry): FreehireFeed {
  const board = entry.board.trim().toLowerCase();
  const api = 'https://api.inploi.com/search/results';
  return feed({
    id: atsFeedId(entry), name: `${entry.company} (Inploi)`, company: entry.company,
    market: 'Международный', homeUrl: `https://www.inploi.com/company/${encodeURIComponent(board)}/search`,
  }, async (client, delay, sourceId, getKnownVacancy) => {
    if (!/^[a-z0-9][a-z0-9-]{0,127}$/.test(board)) throw new Error('inploi: invalid company slug');
  const firstSearchPage = await client.getTextResolved(`https://www.inploi.com/company/${encodeURIComponent(board)}/search`);
  let searchHtml = firstSearchPage.text;
  const finalUrl = firstSearchPage.url;
    let host = '';
    try {
      const resolved = new URL(finalUrl);
      if (resolved.protocol === 'https:') host = resolved.hostname;
    } catch { /* validated below */ }
    if (!host) throw new Error('inploi: public careers page did not resolve to an https host');
    let credentials = inploiCredentials(searchHtml);
    if (!credentials) {
      const secondPage = await client.getTextResolved(`https://${host}/search`);
      searchHtml = secondPage.text;
      const secondUrl = new URL(secondPage.url);
      if (secondUrl.protocol !== 'https:' || secondUrl.hostname !== host) throw new Error('inploi: search page redirected away from its host');
      credentials = inploiCredentials(searchHtml);
    }
    if (!credentials) throw new Error('inploi: search page did not expose a valid API key and segment');
    const pageSize = 100;
    const maxTotal = 50_000;
    const listed: Record<string, unknown>[] = [];
    let total: number | undefined;
    let lastPage: number | undefined;
    for (let page = 1; ; page += 1) {
      if (page > Math.ceil(maxTotal / pageSize)) throw new Error('inploi: listing exceeded page limit');
      if (page > 1) await client.pause(delay);
      const query = new URLSearchParams({ 'filters[segment_ids][0]': credentials.segment, query: '', page: String(page), per_page: String(pageSize) });
      const response = record(await client.getJson(`${api}?${query}`, { headers: { 'x-publishable-key': credentials.key } })) as InploiEnvelope;
      const pagination = record(response.pagination);
      const pageTotal = numeric(pagination.total);
      const currentPage = numeric(pagination.current_page);
      const pageCount = numeric(pagination.last_page);
      let pageRows: unknown = response.data;
      if (typeof pageRows === 'string') {
        try { pageRows = JSON.parse(pageRows) as unknown; } catch { throw new Error(`inploi: page ${page} data is unreadable`); }
      }
      if (!Array.isArray(pageRows) || pageTotal === undefined || currentPage !== page || pageCount === undefined) {
        throw new Error(`inploi: page ${page} omitted listing data or pagination`);
      }
      const expectedLast = Math.max(1, Math.ceil(pageTotal / pageSize));
      const expectedRows = Math.min(pageSize, Math.max(pageTotal - (page - 1) * pageSize, 0));
      if (pageCount !== expectedLast || pageRows.length !== expectedRows) throw new Error(`inploi: incomplete page ${page} (${pageRows.length}/${expectedRows})`);
      if (total === undefined) {
        total = pageTotal;
        lastPage = pageCount;
        if (total > maxTotal) throw new Error('inploi: board exceeds listing safety limit');
      } else if (total !== pageTotal || lastPage !== pageCount) throw new Error('inploi: pagination changed during walk');
      listed.push(...pageRows.map(record));
      if (page >= pageCount) break;
    }
    if (listed.length !== total) throw new Error(`inploi: read ${listed.length} of ${total} postings`);
    const rows: Row[] = [];
    let partial = false;
    let detailBudget = 100;
    for (const item of listed) {
      const id = text(item.id).trim();
      const title = text(item.title).trim();
      if (!id || id === '0' || !title) { partial = true; continue; }
      const company = text(item.company_name).trim() || entry.company;
      const location = [text(item.town), text(item.city), text(item.country)].filter(Boolean).join(', ');
      const workMode = text(item.location_type).trim().toLowerCase();
      const periodMap: Readonly<Record<string, NonNullable<Row['salary']>['period']>> = {
        ANNUALLY: 'year',
        MONTHLY: 'month',
        HOURLY: 'hour',
      };
      const period = periodMap[text(item.pay_type).trim().toUpperCase()];
      const currency = (text(item.pay_currency) || text(item.currency_code)).trim().toUpperCase();
      const masked = item.pay_mask === true || item.pay_display === false;
      const salaryMin = numeric(item.pay_min);
      const salaryMax = numeric(item.pay_max);
      const pay = numeric(item.pay);
      const salaryFrom = salaryMin ?? (salaryMax === undefined ? pay : undefined);
      const salaryTo = salaryMax ?? (salaryMin === undefined ? pay : undefined);
      const salary = !masked && period && /^[A-Z]{3}$/.test(currency) && (salaryMin !== undefined || salaryMax !== undefined || pay !== undefined)
        ? {
            ...(salaryFrom !== undefined ? { from: Math.round(salaryFrom) } : {}),
            ...(salaryTo !== undefined ? { to: Math.round(salaryTo) } : {}),
            currency,
            period,
          }
        : undefined;
      const url = `https://${host}/job/${encodeURIComponent(id)}`;
      const known = getKnownVacancy?.(`${sourceId}:${id}`);
      let description = known?.description;
      if ((!known || known.description.trim() === known.title.trim()) && detailBudget > 0) {
        detailBudget -= 1;
        try {
          await client.pause(delay);
          const html = await client.getText(url);
          const posting = readJsonLdPostings(html)[0];
          if (!posting?.description?.trim()) partial = true;
          else description = posting.description;
        } catch { partial = true; }
      } else if (!known) partial = true;
      rows.push({
        externalId: id,
        title: known?.title || title,
        company,
        location,
        remote: ['remote', 'fully_remote'].includes(workMode),
        description,
        employmentType: inploiEmploymentType(text(item.employment_type) || text(item.contract_type)),
        publishedAt: text(item.created_at) ? fromIso(text(item.created_at)) : undefined,
        salary,
        url,
      });
    }
    return { rows, partial };
  });
}

function inploiEmploymentType(value: string): string | undefined {
  const normalized = value.trim().toLowerCase();
  if (/intern/.test(normalized)) return 'internship';
  if (/part.?time/.test(normalized)) return 'part_time';
  if (/contract|temporary|freelance/.test(normalized)) return 'contract';
  if (/full.?time|permanent/.test(normalized)) return 'full_time';
  return undefined;
}

let prospectiveTail: Promise<void> = Promise.resolve();
let prospectiveNextAt = 0;
function paceProspective(client: import('./feedClient').FeedClient): Promise<void> {
  const next = prospectiveTail.then(async () => {
    const wait = Math.max(0, prospectiveNextAt - Date.now());
    if (wait > 0) await client.pause(wait);
    prospectiveNextAt = Date.now() + 1_000;
  });
  prospectiveTail = next.then(() => undefined, () => undefined);
  return next;
}

function prospectiveSza(szas: Record<string, unknown>, key: string): string {
  return text(szas[key]).trim();
}

function prospectiveDirectLink(raw: string): string | undefined {
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== 'https:' || !url.host || url.pathname.includes('/redirect/')) return undefined;
    url.search = '';
    url.hash = '';
    return url.toString();
  } catch {
    return undefined;
  }
}

function prospectiveFeed(entry: AtsBoardEntry): FreehireFeed {
  const board = entry.board.trim();
  const api = 'https://ohws.prospective.ch/public/v1';
  return feed({
    id: atsFeedId(entry), name: `${entry.company} (Prospective)`, company: entry.company,
    market: 'Швейцария и Европа', homeUrl: '', pageDelayMs: 1_000,
  }, async (client, _delay, sourceId, getKnownVacancy) => {
    if (!/^[1-9][0-9]{0,9}$/.test(board)) throw new Error('prospective: board must be a medium id');
    const pageSize = 200;
    const maxPages = 50;
    const maxDetails = 25;
    const listed: Record<string, unknown>[] = [];
    let total: number | undefined;
    let listingPartial = false;
    for (let page = 0; page < maxPages; page += 1) {
      await paceProspective(client);
      const query = new URLSearchParams({ lang: 'de', limit: String(pageSize), offset: String(page * pageSize) });
      const response = record(await client.getJson(`${api}/medium/${board}/jobs?${query}`));
      const pageTotal = numeric(response.total);
      const jobs = Array.isArray(response.jobs) ? response.jobs.map(record) : null;
      if (pageTotal === undefined || !jobs) throw new Error(`prospective: page ${page} omitted total or jobs`);
      if (total === undefined) total = pageTotal;
      else if (total !== pageTotal) listingPartial = true;
      listed.push(...jobs);
      if (jobs.length < pageSize) {
        if (listed.length !== pageTotal) listingPartial = true;
        break;
      }
      if (page === maxPages - 1) throw new Error('prospective: board exceeded page safety limit');
    }
    if (total === undefined) throw new Error('prospective: listing total missing');
    const rows: Row[] = [];
    const seen = new Set<string>();
    let detailBudget = maxDetails;
    let partial = listingPartial;
    const bodyFields: readonly [string, string][] = [
      ['sza_introduction', ''], ['sza_short_description', ''], ['sza_tasks', 'Tasks'],
      ['sza_requirements', 'Requirements'], ['sza_education', 'Education'],
      ['sza_language_requirements', 'Languages'], ['sza_benefits', 'Benefits'],
      ['sza_company_profil', 'About the company'], ['sza_application', 'Application'],
    ];
    for (const job of listed) {
      const id = text(job.id).trim();
      const viewKey = text(job.viewkey).trim();
      const title = htmlToFeedText(text(job.title) || prospectiveSza(record(job.szas), 'sza_title')).trim();
      const szas = record(job.szas);
      if (!id || seen.has(id) || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(viewKey) || !title) {
        partial = true;
        continue;
      }
      seen.add(id);
      const directUrl = prospectiveDirectLink(text(record(job.links).directlink));
      if (!directUrl) continue; // Prospective lists redirects to other ATS platforms too.
      const known = getKnownVacancy?.(`${sourceId}:${id}`);
      let company = known?.company || entry.company;
      let description = known?.description;
      let location = [prospectiveSza(szas, 'sza_workplace.city'), prospectiveSza(szas, 'sza_workplace.region')].filter(Boolean).join(', ')
        || [prospectiveSza(szas, 'sza_location.city'), prospectiveSza(szas, 'sza_location.region')].filter(Boolean).join(', ');
      const country = prospectiveSza(szas, 'sza_workplace.country') || prospectiveSza(szas, 'sza_location.country');
      if (country) location = [location, country].filter(Boolean).join(', ');
      if (!description) {
        description = bodyFields.map(([key, heading]) => {
          const value = prospectiveSza(szas, key);
          return value ? `${heading ? `${heading}: ` : ''}${value}` : '';
        }).filter(Boolean).join('\n\n');
        for (let index = 2; index <= 9; index += 1) {
          const benefit = prospectiveSza(szas, `sza_benefits_${index}`);
          if (benefit) description += `\n\nBenefits: ${benefit}`;
        }
      }
      let publishedAt = text(job.start_date) ? fromLooseDate(text(job.start_date)) : undefined;
      let employmentType: string | undefined;
      if ((!known || known.description.trim() === known.title.trim()) && detailBudget > 0 && viewKey) {
        detailBudget -= 1;
        await paceProspective(client);
        try {
          const html = await client.getText(`${api}/jobs/${encodeURIComponent(viewKey)}`);
          const posting = readJsonLdPostings(html)[0];
          if (posting) {
            company = posting.company || company;
            description = posting.description || description;
            location = posting.location || location;
            publishedAt = posting.datePosted ? fromLooseDate(posting.datePosted) : publishedAt;
            employmentType = inploiEmploymentType(posting.employmentType ?? '');
          }
        } catch {
          partial = true;
        }
      } else if (!known) partial = true;
      rows.push({ externalId: id, title, company, location, description,
        remote: REMOTE_RE.test(location), employmentType, publishedAt, url: directUrl });
    }
    return { rows, partial };
  });
}

interface PeopleSoftBoard {
  readonly host: string;
  readonly path: string;
}
interface PeopleSoftRow { readonly id: string; readonly title: string; readonly location: string; readonly opened: string }
interface PeopleSoftPage {
  readonly total: number;
  readonly rows: readonly PeopleSoftRow[];
  readonly action: string;
  readonly fields: URLSearchParams;
}

function parsePeopleSoftBoard(value: string): PeopleSoftBoard {
  const parts = value.trim().replace(/^\/+|\/+$/g, '').split('/');
  if (parts.length !== 4 || parts.some((part) => !part || /[?#:@\s]/.test(part))) throw new Error('peoplesoft: board must be <host>/<site>/<portal>/<node>');
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(parts[0]!)) throw new Error('peoplesoft: invalid tenant host');
  return { host: parts[0]!.toLowerCase(), path: parts.slice(1).map(encodeURIComponent).join('/') };
}

function peopleSoftSearchUrl(board: PeopleSoftBoard): string {
  return `https://${board.host}/psc/${board.path}/c/HRS_HRAM_FL.HRS_CG_SEARCH_FL.GBL?Page=HRS_APP_SCHJOB_FL&Action=U&FOCUS=Applicant&SiteId=1`;
}

function peopleSoftPostingUrl(board: PeopleSoftBoard, id: string): string {
  const query = new URLSearchParams({ Page: 'HRS_APP_JBPST_FL', Action: 'U', FOCUS: 'Applicant', SiteId: '1', JobOpeningId: id, PostingSeq: '1' });
  return `https://${board.host}/psc/${board.path}/c/HRS_HRAM_FL.HRS_CG_SEARCH_FL.GBL?${query}`;
}

function parsePeopleSoftPage(html: string): PeopleSoftPage {
  const form = /<form\b(?=[^>]*\bname=["']win0["'])[^>]*>/i.exec(html);
  if (!form) throw new Error('peoplesoft: PeopleSoft win0 form missing');
  const action = htmlAttr(form[0], 'action');
  if (!action) throw new Error('peoplesoft: form action missing');
  const fields = new URLSearchParams();
  const formBody = innerHtmlForOpening(html, form);
  if (formBody === undefined) throw new Error('peoplesoft: form body is unreadable');
  for (const match of formBody.matchAll(/<input\b[^>]*>/gi)) {
    const tag = match[0];
    const name = htmlAttr(tag, 'name');
    if (!name) continue;
    const type = htmlAttr(tag, 'type').toLowerCase();
    if ((type === 'checkbox' || type === 'radio') && !/\bchecked(?:\s|=|>)/i.test(tag)) continue;
    fields.set(name, htmlAttr(tag, 'value'));
  }
  for (const match of formBody.matchAll(/<textarea\b[^>]*>[\s\S]*?<\/textarea\s*>/gi)) {
    const name = htmlAttr(match[0].slice(0, match[0].indexOf('>') + 1), 'name');
    const value = /<textarea\b[^>]*>([\s\S]*?)<\/textarea\s*>/i.exec(match[0])?.[1] ?? '';
    if (name) fields.set(name, htmlToFeedText(value));
  }
  for (const match of formBody.matchAll(/<select\b[^>]*>[\s\S]*?<\/select\s*>/gi)) {
    const select = match[0];
    const opening = select.slice(0, select.indexOf('>') + 1);
    const name = htmlAttr(opening, 'name');
    if (!name) continue;
    const option = /<option\b(?=[^>]*\bselected(?:\s|=|>))[^>]*>/i.exec(select)?.[0] ?? /<option\b[^>]*>/i.exec(select)?.[0];
    if (option) fields.set(name, htmlAttr(option, 'value'));
  }
  const countHtml = elementHtmlById(html, 'win0divHRS_AGNT_RSLT_Irowcnt$0') ?? '';
  const countText = htmlToFeedText(countHtml).replace(/(\d)[\s\u00a0.,](\d{3})\b/g, '$1$2');
  const of = /\bof\s+(\d+)/i.exec(countText)?.[1];
  const numbers = countText.match(/\d+/g) ?? [];
  const total = of ? Number(of) : numbers.length ? Number(numbers[numbers.length - 1]) : Number.NaN;
  if (!Number.isSafeInteger(total) || total < 0) throw new Error('peoplesoft: listing row count missing');
  const rowIds = [...html.matchAll(/id=["']HRS_AGNT_RSLT_I\$0_row_(\d+)["']/gi)].map((match) => match[1]!);
  const rows: PeopleSoftRow[] = [];
  for (const index of new Set(rowIds)) {
    const id = htmlToFeedText(elementHtmlById(html, `HRS_APP_JBSCH_I_HRS_JOB_OPENING_ID$${index}`) ?? '').trim();
    const title = htmlToFeedText(elementHtmlById(html, `SCH_JOB_TITLE$${index}`) ?? '').trim();
    const location = htmlToFeedText(elementHtmlById(html, `LOCATION$${index}`) ?? '').trim();
    const opened = htmlToFeedText(elementHtmlById(html, `SCH_OPENED$${index}`) ?? '').trim();
    if (id && title) rows.push({ id, title, location, opened });
  }
  return { total, rows, action, fields };
}

function peopleSoftPosting(html: string, row: PeopleSoftRow, url: string): Row | undefined {
  const id = htmlToFeedText(elementHtmlById(html, 'HRS_SCH_WRK2_HRS_JOB_OPENING_ID') ?? '').trim();
  if (id !== row.id) return undefined;
  const chunks: string[] = [];
  for (let index = 0; index < 200; index += 1) {
    const body = elementHtmlById(html, `HRS_SCH_PSTDSC_DESCRLONG$${index}`);
    if (body === undefined) break;
    const label = htmlToFeedText(elementHtmlById(html, `HRS_SCH_WRK_DESCR100$${index}lbl`) ?? '').trim();
    if (label) chunks.push(`${label}\n${body}`);
    else chunks.push(body);
  }
  const description = chunks.join('\n\n');
  if (!htmlToFeedText(description).trim()) return undefined;
  const title = htmlToFeedText(elementHtmlById(html, 'HRS_SCH_WRK2_POSTING_TITLE') ?? '').trim() || row.title;
  const timeType = htmlToFeedText(elementHtmlById(html, 'HRS_SCH_WRK_HRS_FULL_PART_TIME') ?? '').trim().toLowerCase();
  const employmentType = timeType.startsWith('full') ? 'full_time' : timeType.startsWith('part') ? 'part_time' : undefined;
  return { externalId: row.id, title, location: row.location, description, employmentType, url,
    publishedAt: row.opened ? fromLooseDate(row.opened) : undefined };
}

function peoplesoftFeed(entry: AtsBoardEntry): FreehireFeed {
  const board = parsePeopleSoftBoard(entry.board);
  const homeUrl = peopleSoftSearchUrl(board);
  return feed({
    id: atsFeedId(entry), name: `${entry.company} (PeopleSoft)`, company: entry.company,
    market: 'Международный', homeUrl,
  }, async (client, delay, sourceId, getKnownVacancy) => {
    let page = parsePeopleSoftPage(await client.getText(homeUrl, { session: true }));
    const all = new Map<string, PeopleSoftRow>();
    for (let postback = 0; ; postback += 1) {
      for (const row of page.rows) all.set(row.id, row);
      if (all.size >= page.total) break;
      if (postback >= 200) throw new Error('peoplesoft: postback limit reached before full listing');
      if (postback > 0) await client.pause(delay);
      const action = new URL(page.action, homeUrl);
      if (action.protocol !== 'https:' || action.hostname.toLowerCase() !== board.host) throw new Error('peoplesoft: form action leaves the verified host');
      page.fields.set('ICAction', 'HRS_AGNT_RSLT_I$hdown$0');
      const html = await client.getText(action.toString(), {
        method: 'POST',
        bodyText: page.fields.toString(),
        session: true,
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
      });
      const next = parsePeopleSoftPage(html);
      if (next.total !== page.total || next.rows.length <= page.rows.length) throw new Error('peoplesoft: postback did not extend the stated listing');
      page = next;
    }
    if (all.size !== page.total) throw new Error(`peoplesoft: listed ${all.size} of ${page.total} postings`);
    let partial = false;
    let detailBudget = 25;
    const rows: Row[] = [];
    for (const row of all.values()) {
      const known = getKnownVacancy?.(`${sourceId}:${row.id}`);
      let output: Row | undefined;
      if (known && known.description.trim() !== known.title.trim()) {
        output = { externalId: row.id, title: row.title || known.title, company: entry.company,
          location: row.location || known.location, description: known.description, publishedAt: row.opened ? fromLooseDate(row.opened) : known.publishedAt,
          url: peopleSoftPostingUrl(board, row.id) };
      } else if (detailBudget > 0) {
        detailBudget -= 1;
        try {
          await client.pause(delay);
          const postingUrl = peopleSoftPostingUrl(board, row.id);
          const detail = await client.getText(postingUrl, { session: true });
          output = peopleSoftPosting(detail, row, postingUrl);
          if (output) output = { ...output, company: entry.company, url: postingUrl };
          else partial = true;
        } catch { partial = true; }
      } else {
        partial = true;
        output = { externalId: row.id, title: row.title, company: entry.company, location: row.location,
          publishedAt: row.opened ? fromLooseDate(row.opened) : undefined,
          url: peopleSoftPostingUrl(board, row.id) };
      }
      if (output) rows.push(output);
    }
    return { rows, partial };
  });
}

interface RecruitingSolutionsJob {
  readonly jobId: string;
  readonly title: string;
  readonly company: string;
  readonly description: string;
  readonly link: string;
  readonly datePosted: string;
  readonly teleComuteId: string;
  readonly isActive: boolean;
  readonly country: string;
  readonly location: { readonly city?: string; readonly countryProvince?: string };
}

function recruitingSolutionsBaseId(value: string): string {
  return value.split('-', 1)[0] ?? '';
}

function recruitingSolutionsLocaleRank(value: string): number {
  const suffix = value.slice(value.indexOf('-') + 1);
  return suffix === 'en_GB' ? 3 : suffix === 'en_US' ? 2 : 1;
}

function recruitingSolutionsFeed(entry: AtsBoardEntry): FreehireFeed {
  const board = entry.board.trim();
  return feed({
    id: atsFeedId(entry), name: `${entry.company} (Recruiting Solutions)`, company: entry.company,
    market: 'Международный', homeUrl: '',
  }, async (client, delay) => {
    if (!/^[a-z0-9][a-z0-9-]*$/i.test(board)) throw new Error('recruitingsolutions: invalid customer id');
    const pageSize = 50;
    const best = new Map<string, RecruitingSolutionsJob>();
    let total: number | undefined;
    for (let skip = 0, page = 0; ; skip += pageSize, page += 1) {
      if (page > 0) await client.pause(delay);
      if (page >= 2_000) throw new Error('recruitingsolutions: page limit reached');
      const payload = record(await client.getJson('https://production.api.recruiting-solutions.org/search', {
        method: 'POST',
        body: { count: true, facets: [], filter: '', search: '*', skip },
        headers: { customerId: board },
      }));
      const count = numeric(payload['@odata.count']);
      if (count === undefined || !Array.isArray(payload.value)) throw new Error('recruitingsolutions: response omitted count or records');
      if (total === undefined) total = count;
      else if (count !== total) throw new Error('recruitingsolutions: total changed during pagination');
      const records = payload.value.map((item) => record(item) as unknown as RecruitingSolutionsJob);
      for (const item of records) {
        if (!item.isActive) continue;
        const baseId = recruitingSolutionsBaseId(text(item.jobId).trim());
        if (!baseId) continue;
        const previous = best.get(baseId);
        if (!previous || recruitingSolutionsLocaleRank(text(item.jobId)) > recruitingSolutionsLocaleRank(text(previous.jobId))) {
          best.set(baseId, item);
        }
      }
      if (records.length === 0 || skip + pageSize >= count) {
        if (count > skip && records.length === 0) throw new Error('recruitingsolutions: empty page before stated count');
        break;
      }
      if (records.length !== pageSize) throw new Error('recruitingsolutions: short page before stated count');
    }
    if (total === undefined) throw new Error('recruitingsolutions: total missing');
    const rows: Row[] = [];
    for (const [id, item] of best) {
      let url = '';
      try {
        const parsed = new URL(text(item.link));
        if (parsed.protocol === 'https:') {
          parsed.search = '';
          parsed.hash = '';
          url = parsed.toString();
        }
      } catch { /* invalid links are not usable postings */ }
      if (!url || !text(item.title).trim()) continue;
      const telecommute = text(item.teleComuteId);
      const mode = telecommute === 'telecommute2' ? 'remote' : telecommute === 'telecommute1' ? 'hybrid' : telecommute === 'telecommute3' ? 'onsite' : '';
      const location = [text(item.location?.city), text(item.country)].filter(Boolean).join(', ');
      rows.push({ externalId: id, title: text(item.title).trim(), company: text(item.company).trim() || entry.company,
        location, remote: mode === 'remote', description: text(item.description),
        publishedAt: text(item.datePosted) ? fromIso(text(item.datePosted)) : undefined, url });
    }
    return { rows, partial: false };
  });
}

function talentadoreFeed(entry: AtsBoardEntry): FreehireFeed {
  const board = entry.board.trim();
  return feed({
    id: atsFeedId(entry), name: `${entry.company} (TalentAdore)`, company: entry.company,
    market: 'Международный', homeUrl: '',
  }, async (client) => {
    if (!/^[a-z0-9_-]+$/i.test(board)) throw new Error('talentadore: invalid feed token');
    const response = record(await client.getJson(`https://ats.talentadore.com/positions/${encodeURIComponent(board)}/json?v=2`));
    if (!Array.isArray(response.jobs)) throw new Error('talentadore: jobs list missing');
    if (response.jobs.length > 50_000) throw new Error('talentadore: listing exceeds safety limit');
    const rows: Row[] = [];
    let partial = false;
    const seen = new Set<string>();
    for (const raw of response.jobs) {
      const item = record(raw);
      const id = text(item.job_token).trim();
      const title = text(item.name).trim();
      const rawUrl = text(item.link).trim();
      let url = '';
      try {
        const parsed = new URL(rawUrl);
        if (parsed.protocol === 'https:') url = parsed.toString();
      } catch { /* invalid link is not a usable posting */ }
      if (!id || !title || !url || seen.has(id)) {
        partial = true;
        continue;
      }
      seen.add(id);
      const location = [text(item.city), text(item.county), text(item.country)].filter(Boolean).join(', ');
      const description = text(item.description_html) || text(item.description_text) || title;
      const date = text(item.start_date) || text(item.updated);
      rows.push({ externalId: id, title, company: entry.company, location,
        remote: REMOTE_RE.test(location), description,
        publishedAt: date ? fromIso(date) : undefined, url });
    }
    if (response.jobs.length > 0 && rows.length === 0) throw new Error('talentadore: no usable posting rows');
    return { rows, partial };
  });
}

function vouchEmploymentType(raw: unknown): string | undefined {
  const value = (asArray(raw) ?? []).map((item) => text(item).toLowerCase()).join(' ');
  if (/\bintern(ship)?\b/.test(value)) return 'internship';
  if (/\bpart[ -]?time\b/.test(value)) return 'part_time';
  if (/\b(contract|contractor|temporary|temp)\b/.test(value)) return 'contract';
  if (/\bfull[ -]?time\b/.test(value)) return 'full_time';
  return undefined;
}

function vouchFeed(entry: AtsBoardEntry): FreehireFeed {
  const board = entry.board.trim().toLowerCase();
  const homeUrl = `https://vouch.careers/companies/${encodeURIComponent(board)}`;
  return feed({
    id: atsFeedId(entry), name: `${entry.company} (Vouch)`, company: entry.company,
    market: 'Международный', homeUrl, pageDelayMs: 300,
  }, async (client, _delay, _sourceId, getKnownVacancy) => {
    if (!/^[a-z0-9][a-z0-9-]{0,127}$/.test(board)) throw new Error('vouch: invalid company board slug');
    const flight = nextFlight(await client.getText(homeUrl), 'vouch');
    const rawListings = flightSlice(flight, '"listings":', '[');
    if (!rawListings) throw new Error('vouch: listings array missing');
    const listings = JSON.parse(rawListings) as unknown;
    if (!Array.isArray(listings)) throw new Error('vouch: listings payload is not an array');
    if (listings.length > 50_000) throw new Error('vouch: listing exceeds safety limit');

    const rows: Row[] = [];
    const seen = new Set<string>();
    let partial = false;
    for (const raw of listings) {
      const item = record(raw);
      if (item.activated !== true || item.draft === true || item.unlisted === true) continue;
      const id = text(item.id).trim();
      const title = htmlToFeedText(text(item.title)).trim();
      if (!/^[a-z0-9_-]{1,128}$/i.test(id) || !title || seen.has(id)) {
        partial = true;
        continue;
      }
      seen.add(id);

      const fallbackUrl = `${homeUrl}/${encodeURIComponent(id)}`;
      let url = fallbackUrl;
      try {
        const parsed = new URL(text(item.url) || fallbackUrl, homeUrl);
        if (parsed.protocol !== 'https:' || parsed.hostname.toLowerCase() !== 'vouch.careers') {
          partial = true;
          continue;
        }
        url = parsed.toString();
      } catch {
        partial = true;
        continue;
      }

      const locations = (asArray(item.locations) ?? []).map(record);
      const firstLocation = locations[0];
      const location = firstLocation
        ? text(firstLocation.address).trim() ||
          [text(firstLocation.city), text(firstLocation.administrative_area), text(firstLocation.country)]
            .map((part) => part.trim()).filter(Boolean).join(', ')
        : '';
      const types = (asArray(item.employmentType) ?? []).map((part) => text(part).toLowerCase());
      const companyRecord = record(item.company);
      const known = getKnownVacancy?.(`${atsFeedId(entry)}:${id}`);
      const htmlParts = [item.description, item.must, item.nice]
        .map((part) => text(part).trim())
        .filter(Boolean)
        .map((part) => htmlToFeedText(part).trim())
        .filter(Boolean);
      const pitch = text(item.pitch).trim();
      const description = [pitch, ...htmlParts].filter(Boolean).join('\n\n') || known?.description;
      const publishedAt = text(item.publishedAt).trim();
      rows.push({
        externalId: id,
        title,
        company: text(companyRecord.name).trim() || known?.company || entry.company,
        location: location || known?.location,
        remote: types.some((type) => /\bremote\b/.test(type)) || REMOTE_RE.test(location),
        description,
        employmentType: vouchEmploymentType(item.employmentType) ?? known?.employmentType,
        publishedAt: publishedAt ? fromIso(publishedAt) : known?.publishedAt,
        url,
      });
    }
    if (listings.length > 0 && rows.length === 0) throw new Error('vouch: no usable active postings');
    return { rows, partial };
  });
}

function talentgladeFeed(entry: AtsBoardEntry): FreehireFeed {
  const board = entry.board.trim().toLowerCase();
  const host = `https://${encodeURIComponent(board)}.talentglade.com`;
  const listUrl = `${host}/__careers?company_slug=${encodeURIComponent(board)}&type=jobs`;
  return feed({
    id: atsFeedId(entry), name: `${entry.company} (Talentglade)`, company: entry.company,
    market: 'Международный', homeUrl: `${host}/`, pageDelayMs: 300,
  }, async (client, _delay, sourceId, getKnownVacancy) => {
    if (!/^(?:[a-z0-9]|[a-z0-9][a-z0-9-]{0,61}[a-z0-9])$/.test(board)) throw new Error('talentglade: invalid tenant slug');
    const listing = record(await client.getJson(listUrl));
    const companyInfo = record(listing.company);
    if (
      companyInfo.slug !== board || !Array.isArray(listing.jobs) ||
      typeof listing.total !== 'number' || !Number.isSafeInteger(listing.total) ||
      listing.total !== listing.jobs.length ||
      listing.jobs.length > 50_000
    ) throw new Error('talentglade: incomplete or mismatched listing');
    const company = text(companyInfo.brand_name).trim() || text(companyInfo.name).trim() || entry.company;
    const ids = new Set<string>();
    const rows: Row[] = [];
    let partial = false;
    for (const raw of listing.jobs) {
      const posting = record(raw);
      const id = text(posting.public_id).trim().toLowerCase();
      const title = htmlToFeedText(text(posting.title)).trim();
      if (!/^[0-9a-f]{32}$/.test(id) || !title || ids.has(id)) {
        partial = true;
        continue;
      }
      ids.add(id);
      const known = getKnownVacancy?.(`${sourceId}:${id}`);
      let description = known?.description;
      let detail = record({});
      if (!known || !description || description.trim() === title) {
        try {
          await client.pause(300);
          detail = record(await client.getJson(
            `${host}/__careers?company_slug=${encodeURIComponent(board)}&type=job&job_id=${encodeURIComponent(id)}`,
          ));
        } catch {
          partial = true;
          if (!known) continue;
        }
      }
      const detailCompany = record(detail.company);
      if (text(detailCompany.slug) === board && text(detail.closed_title).trim()) continue;
      if (Object.keys(detail).length > 0 &&
          (text(detail.public_id).toLowerCase() !== id || text(detailCompany.slug) !== board)) {
        partial = true;
        if (!known) continue;
        detail = record({});
      }
      if (Object.keys(detail).length > 0) {
        const detailTitle = htmlToFeedText(text(detail.title)).trim();
        if (detailTitle) {
          if (detailTitle !== title) partial = true;
        } else partial = true;
        const detailDescription = htmlToFeedText(text(detail.description_html)).trim();
        if (detailDescription) description = detailDescription;
        else if (!known) partial = true;
      }
      const city = text(detail.city).trim() || text(posting.city).trim();
      const country = text(detail.country_code).trim() || text(posting.country_code).trim();
      const workplace = text(detail.workplace_type).trim() || text(posting.workplace_type).trim();
      const publishedAt = text(detail.published_at).trim() || text(posting.published_at).trim();
      rows.push({
        externalId: id,
        title,
        company,
        location: city ? [city, country].filter(Boolean).join(', ') : known?.location,
        description,
        employmentType: known?.employmentType,
        experienceLevel: known?.experienceLevel,
        skills: known?.requiredSkills,
        remote: /remote/i.test(workplace) || REMOTE_RE.test(city),
        publishedAt: publishedAt ? fromIso(publishedAt) : known?.publishedAt,
        url: `${host}/apply/${id}`,
      });
    }
    if (listing.jobs.length > 0 && rows.length === 0) throw new Error('talentglade: no readable active postings');
    return { rows, partial };
  });
}

function itechartFeed(entry: AtsBoardEntry): FreehireFeed {
  const board = entry.board.trim().toLowerCase();
  if (!/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/i.test(board)) throw new Error('itechart: invalid board host');
  return sitemapFeed({
    id: atsFeedId(entry),
    name: `${entry.company} (iTechArt)`,
    company: entry.company,
    market: 'Международный',
    sitemapUrl: `https://${board}/sitemap.xml`,
    vacancyPattern: /\/job-openings\/([a-z0-9-]+)(?:[/?#]|$)/i,
    boardOwnsCompany: true,
  });
}

function jsonAfterMarker(html: string, marker: string): unknown {
  const markerAt = html.indexOf(marker);
  if (markerAt < 0) throw new Error('apploi: page loader data is missing');
  const start = html.indexOf('{', markerAt + marker.length);
  if (start < 0) throw new Error('apploi: page loader object is missing');
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < html.length; index += 1) {
    const char = html[index];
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
        return JSON.parse(html.slice(start, index + 1)) as unknown;
      } catch {
        throw new Error('apploi: page loader JSON is unreadable');
      }
    }
  }
  throw new Error('apploi: page loader JSON is truncated');
}

function apploiRows(payload: unknown): unknown[] | undefined {
  if (Array.isArray(payload)) return payload;
  const root = record(payload);
  if (Array.isArray(root.data)) return root.data;
  const nested = record(root.data);
  if (Array.isArray(nested.data)) return nested.data;
  if (Array.isArray(root.results)) return root.results;
  return undefined;
}

function apploiJobRow(
  raw: unknown,
  board: string,
  company: string,
  publicUrl: string,
  links: ReadonlyMap<string, string>,
  known?: UnifiedVacancy,
): Row | undefined {
  const item = record(raw);
  const id = text(item.id).trim();
  const title = htmlToFeedText(text(item.name)).trim();
  if (!/^\d+$/.test(id) || !title || text(item.doc_type) && text(item.doc_type) !== 'job') return undefined;
  if (item.hidden === true || item.published === false || (item.team_id != null && text(item.team_id) !== board))
    return undefined;

  const address = record(item.address);
  const locationRecord = record(item.location);
  const location = [
    text(item.city),
    text(item.state),
    text(address.addressLocality),
    text(address.addressRegion),
    text(address.addressCountry),
    typeof item.location === 'string' ? item.location : text(locationRecord.name),
  ].map((part) => part.trim()).filter(Boolean).join(', ');
  const date = text(item.published_date).trim() || text(item.mrq_timestamp).trim();
  const rawUrl = text(item.redirect_apply_url_v2).trim() || text(item.redirect_apply_url).trim() ||
    text(item.external_url).trim();
  let url = links.get(id) ?? new URL(`/job/${encodeURIComponent(id)}`, publicUrl).toString();
  if (rawUrl) {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol === 'https:') url = parsed.toString();
    } catch { /* the observed public job route remains the safe fallback */ }
  }
  const skills = (asArray(item.skills) ?? []).map((skill) => htmlToFeedText(text(skill)).trim()).filter(Boolean);
  return {
    externalId: id,
    title,
    company: text(item.brand_name).trim() || company || known?.company,
    location: location || known?.location,
    remote: REMOTE_RE.test(location),
    description: htmlToFeedText(text(item.description)).trim() || known?.description,
    publishedAt: date ? fromLooseDate(date) : known?.publishedAt,
    employmentType: text(item.job_type).trim() || known?.employmentType,
    skills: skills.length ? skills : known?.requiredSkills,
    url,
  };
}

function apploiFeed(entry: AtsBoardEntry): FreehireFeed {
  const board = entry.board.trim();
  const publicUrl = entry.publicUrl?.trim() ?? '';
  return feed({
    id: atsFeedId(entry), name: `${entry.company} (Apploi)`, company: entry.company,
    market: 'Международный', homeUrl: publicUrl, pageDelayMs: 750,
  }, async (client, delay, sourceId, getKnownVacancy) => {
    if (!/^\d{1,12}$/.test(board)) throw new Error('apploi: invalid team id');
    let page: URL;
    try {
      page = new URL(publicUrl);
    } catch {
      throw new Error('apploi: verified public employer page is missing');
    }
    const path = /^\/jobs\/([a-z0-9][a-z0-9-]{0,127})\/?$/i.exec(page.pathname);
    if (page.protocol !== 'https:' || page.hostname.toLowerCase() !== 'apply-jobs.apploi.com' || !path?.[1])
      throw new Error('apploi: public page host or route is invalid');

    const html = await client.getText(page.toString());
    const context = record(jsonAfterMarker(html, 'window.__remixContext ='));
    const state = record(context.state);
    const loaderData = record(state.loaderData);
    const route = record(loaderData['routes/jobs.$company']);
    const profile = record(route.profile);
    const profileSlug = text(profile.url_slug).trim().toLowerCase();
    const profileId = text(profile.team_id).trim();
    const profileName = htmlToFeedText(text(profile.name)).trim();
    if (profileId !== board || profileSlug !== path[1]!.toLowerCase() || profileName.toLowerCase() !== entry.company.trim().toLowerCase())
      throw new Error('apploi: employer page does not match company name, slug, and team id');

    const links = new Map<string, string>();
    for (const match of html.matchAll(/href=["']([^"']*\/job\/(\d+)(?:\?[^"']*)?)["']/gi)) {
      const href = match[1];
      const id = match[2];
      if (!href || !id || links.has(id)) continue;
      try {
        const url = new URL(href, page);
        if (url.protocol === 'https:' && url.hostname.toLowerCase() === 'apply-jobs.apploi.com')
          links.set(id, url.toString());
      } catch { /* malformed anchor is ignored */ }
    }

    const initialJobs = Array.isArray(route.initialJobs) ? route.initialJobs : [];
    const initialRows = initialJobs
      .map((item) => {
        const id = text(record(item).id).trim();
        return apploiJobRow(item, board, profileName, page.toString(), links, getKnownVacancy?.(`${sourceId}:${id}`));
      })
      .filter((row): row is Row => Boolean(row));

    const apiUrl = `https://api.apploi.com/v1/search/jobs/?language=en&source=company_profile_page&location_filter=0&teams=${encodeURIComponent(board)}`;
    const rows: Row[] = [];
    const seen = new Set<string>();
    let partial = false;
    let apiReadable = true;
    for (let pageNumber = 1; pageNumber <= 500; pageNumber += 1) {
      if (pageNumber > 1) await client.pause(delay);
      let payload: unknown;
      try {
        const url = new URL(apiUrl);
        url.searchParams.set('page', String(pageNumber));
        payload = await client.getJson(url.toString());
      } catch {
        apiReadable = false;
        partial = true;
        break;
      }
      const pageRows = apploiRows(payload);
      if (!pageRows) {
        apiReadable = false;
        partial = true;
        break;
      }
      if (pageRows.length === 0) break;
      let added = 0;
      for (const raw of pageRows) {
        const id = text(record(raw).id).trim();
        const known = id ? getKnownVacancy?.(`${sourceId}:${id}`) : undefined;
        const row = apploiJobRow(raw, board, profileName, page.toString(), links, known);
        if (!row) {
          partial = true;
          continue;
        }
        if (seen.has(row.externalId)) continue;
        seen.add(row.externalId);
        rows.push(row);
        added += 1;
      }
      if (added === 0) {
        partial = true;
        break;
      }
      if (pageNumber === 500) partial = true;
    }

    if (!apiReadable) {
      for (const row of initialRows) {
        if (!seen.has(row.externalId)) {
          seen.add(row.externalId);
          rows.push(row);
        }
      }
    } else if (initialRows.length > 0 && rows.length === 0) {
      // The public page has postings but the search API returned no usable records.
      rows.push(...initialRows);
      partial = true;
    }
    if (initialJobs.length > 0 && initialRows.length === 0) partial = true;
    return { rows, partial: partial || !apiReadable };
  });
}

export function atsBoardFeed(entry: AtsBoardEntry): FreehireFeed {
  if (entry.provider === 'icims') return icimsFeed(entry);
  if (entry.provider === 'jobvite') return jobviteFeed(entry);
  if (entry.provider === 'successfactors') return successfactorsFeed(entry);
  if (entry.provider === 'radancy') return radancyFeed(entry);
  if (entry.provider === 'hirebridge') return hirebridgeFeed(entry);
  if (entry.provider === 'hireclick') return hireclickFeed(entry);
  if (entry.provider === 'oorwin') return oorwinFeed(entry);
  if (entry.provider === 'humanbit') return humanbitFeed(entry);
  if (entry.provider === 'scalis') return scalisFeed(entry);
  if (entry.provider === 'northstone') return northstoneFeed(entry);
  if (entry.provider === 'rapyd') return rapydFeed(entry);
  if (entry.provider === 'selfrecruit') return selfrecruitFeed(entry);
  if (entry.provider === 'hrsmart') return hrsmartFeed(entry);
  if (entry.provider === 'ismartrecruit') return ismartRecruitFeed(entry);
  if (entry.provider === 'huntflow') return huntflowFeed(entry);
  if (entry.provider === 'intervieweb') return interviewebFeed(entry);
  if (entry.provider === 'inploi') return inploiFeed(entry);
  if (entry.provider === 'prospective') return prospectiveFeed(entry);
  if (entry.provider === 'peoplesoft') return peoplesoftFeed(entry);
  if (entry.provider === 'recruitingsolutions') return recruitingSolutionsFeed(entry);
  if (entry.provider === 'talentadore') return talentadoreFeed(entry);
  if (entry.provider === 'vouch') return vouchFeed(entry);
  if (entry.provider === 'talentglade') return talentgladeFeed(entry);
  if (entry.provider === 'itechart') return itechartFeed(entry);
  if (entry.provider === 'apploi') return apploiFeed(entry);
  if (entry.provider === 'deel') return deelFeed(entry);
  if (entry.provider === 'oracle') return oracleFeed(entry);
  throw new Error(`ats_board_feed_missing: ${entry.provider}`);
}

/** Карточка Oracle: текст по публичной ссылке `/sites/<site>/job/<id>`. */
export const ORACLE_DETAIL: DetailTextSource = {
  format: 'json',
  detailUrl: (_sourceId, vacancy) => {
    try {
      const url = new URL(vacancy.url);
      const m = url.pathname.match(
        /^\/hcmUI\/CandidateExperience\/[a-z-]+\/sites\/(\w+)\/job\/(\d+)$/,
      );
      if (url.protocol !== 'https:' || !url.hostname.endsWith('.oraclecloud.com') || !m) {
        return undefined;
      }
      return (
        `${url.origin}/hcmRestApi/resources/latest/recruitingCEJobRequisitionDetails` +
        `?expand=all&onlyData=true&finder=ById;Id=%22${m[2]}%22,siteNumber=${m[1]}`
      );
    } catch {
      return undefined;
    }
  },
  readText: (payload) => {
    const d = record(asArray(record(payload).items)?.[0]);
    return ['ExternalDescriptionStr', 'ExternalResponsibilitiesStr', 'ExternalQualificationsStr']
      .map((key) => text(d[key]))
      .filter((part) => part.trim())
      .map((part) => htmlToFeedText(part).trim())
      .join('\n\n');
  },
  intervalMs: 3_000,
  intervalJitterMs: 2_000,
  throttlePauseMs: 600_000,
};
