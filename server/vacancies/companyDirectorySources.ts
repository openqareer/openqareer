import { isAtsBoardSourceId } from './atsSourceId';
import type { DatabaseSync } from 'node:sqlite';
import { workdayBoardSource, workdaySourceId } from './workdayBoardSources';
import { ATS_PROVIDERS, atsBoardSourceId, type AtsProvider } from './atsBoardAdapters';
import { avatureBoardParts, mokahrBoardParts } from './atsBoardExternalProviders';
import { atsBoardSource } from './atsBoardSources';
import { atsPublicUrlFromCareers } from '../companyDirectory/placement/placementWriter';
import type { RegisteredVacancySource } from './defaultVacancySources';

/**
 * B622 — источники по компаниям справочника. Порядок решения владельца:
 * свой карьерный сайт → ATS этой компании → вакансии компании в LinkedIn по
 * org_id (гостевой поиск f_C). Основной канал — он же канал отклика и
 * побеждает при дубле; прочие доски — второй ярус, агрегаторы — третий.
 */
export type CompanyChannelKind = 'career_site' | 'company_ats' | 'linkedin_company';

export interface DirectoryCompany {
  readonly companyKey: string;
  readonly companyName: string;
  readonly websiteUrl: string | null;
  readonly careersUrl: string | null;
  /** Public employer-facing ATS board URL from company_placement, independent of profile careersUrl. */
  readonly atsPublicUrl?: string | null;
  /** Exact employer board from an already company-matched placement import. */
  readonly exactAtsSourceEvidence?: true;
  readonly linkedinOrgId: string | null;
  readonly atsProvider: string | null;
  readonly atsSlug: string | null;
  readonly evidence?: string | null;
}

export interface CompanyChannel {
  readonly companyKey: string;
  readonly companyName: string;
  readonly kind: CompanyChannelKind;
  readonly sourceId: string;
}

export interface CompanyChannelPlan {
  /** Весь реестр с ярусами: основные каналы — 1, доски и сайты — 2, агрегаторы — 3. */
  readonly sources: readonly RegisteredVacancySource[];
  readonly channels: readonly CompanyChannel[];
}

export const LINKEDIN_COMPANY_SOURCE_PREFIX = 'src-company-li-';
const LINKEDIN_COMPANY_REFRESH_MINUTES = 720;
const KNOWN_PROVIDERS = new Set<string>(ATS_PROVIDERS.map((p) => p.provider));
const ATS_HOSTS =
  /(greenhouse\.io|lever\.co|ashbyhq\.com|workable\.com|recruitee\.com|smartrecruiters\.com|breezy\.hr|pinpointhq\.com|personio\.(de|com)|bamboohr\.com|myworkdayjobs\.com|icims\.com|jobvite\.com|oraclecloud\.com|taleo\.net|csod\.com|keka\.com|applitrack\.com|hrmos\.co|softgarden\.io|career\.softgarden\.de|pandape\.infojobs\.com\.br|pandape\.computrabajo\.com|linkedin\.com|gohire\.io|jobappnetwork\.com|workstream\.us|apply\.clearcompany\.com|jobs\.gusto\.com|comeet\.(co|com)|teamtailor\.com|hireology\.com|rippling\.com|gupy\.io|solides\.com\.br|careers-page\.com|careerplug\.com|applytojob\.com|betterteam\.com|saashr\.com|entertimeonline\.com|yourpayrollhr\.com|mykronos\.com|workforceready\.[a-z.]+|ultipro\.(com|ca|net)|workforcenow\.adp\.com|myjobs\.adp\.com|recruitingbypaycor\.com|dayforcehcm\.com|factorial(?:hr)?\.[a-z.]+|hiringthing\.com|prismhr-hire\.com|oasisrecruit\.com|verahr-hiring\.com|gnahiring\.com|hire\.trakstar\.com|paycomonline\.net|zohorecruit\.(com|eu)|coveto\.de|recruiterflow\.com|apply\.careers\.[a-z0-9.-]+|herp\.careers|helixjobs\.com|rexx-systems\.com|rexx-recruitment\.com|applicantstack\.com|freshteam\.com|talent-soft\.com|profils\.org|mokahr\.com|jobs\.gem\.com|pulse\.tenstreet\.com|avature\.net|careers\.hibob\.com|easyapply\.co|traffit\.com|bizneo\.cloud|inhire\.app|jobs\.feishu\.cn|jobs\.bytedance\.com|dvinci-hr\.com|dvinci-easy\.com|careers\.pageuppeople\.com|jobs\.northmemorial\.com)$/i;
const EXTERNAL_EVIDENCE_PROVIDERS = new Set(['gem', 'rippling', 'avature', 'mokahr']);

function parseCompanyEvidence(raw: string | null | undefined): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function freehireEvidenceMatchesBoard(
  evidence: Readonly<Record<string, unknown>>,
  provider: string,
  board: string,
): boolean {
  const candidate = evidence.freehireCandidate;
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) return false;
  const boards = (candidate as Record<string, unknown>).boards;
  if (!Array.isArray(boards)) return false;
  return boards.some((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
    const source = item as Record<string, unknown>;
    return (
      typeof source.provider === 'string' &&
      typeof source.slug === 'string' &&
      source.provider.toLowerCase() === provider.toLowerCase() &&
      source.slug.toLowerCase() === board.toLowerCase()
    );
  });
}

/**
 * Gem, Rippling, Avature and MokaHR are read through public endpoints, where an
 * answering board proves it exists but not whose it is: require an exact importer
 * record, a FreeHire job card tied to this company and board, or a first-party
 * career-page link. Providers already polled in production keep their sources.
 */
function atsEvidenceAllows(company: DirectoryCompany, provider: string, board: string): boolean {
  if (!EXTERNAL_EVIDENCE_PROVIDERS.has(provider)) return true;
  if (provider === 'avature' && !avatureBoardParts(board)) return false;
  if (provider === 'mokahr' && !mokahrBoardParts(board)) return false;
  const evidence = parseCompanyEvidence(company.evidence);
  const ats =
    evidence.ats && typeof evidence.ats === 'object' && !Array.isArray(evidence.ats)
      ? (evidence.ats as Record<string, unknown>)
      : undefined;
  if (ats?.confirmed === false) return false;
  if (company.exactAtsSourceEvidence) return true;
  if (freehireEvidenceMatchesBoard(evidence, provider, board)) return true;
  const expectedSourceId = atsBoardSourceId(provider as AtsProvider, board);
  const verified = evidence.verifiedAtsSources;
  const exactVerifiedImport =
    Array.isArray(verified) &&
    verified.some((item) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
      const source = item as Record<string, unknown>;
      return (
        source.sourceId === expectedSourceId &&
        source.provider === provider &&
        source.slug === board
      );
    });
  if (exactVerifiedImport) return true;
  const value = typeof ats?.value === 'string' ? ats.value : '';
  const how = typeof ats?.how === 'string' ? ats.how : '';
  return (
    ats?.confirmed === true &&
    value.toLowerCase() === `${provider}:${board}`.toLowerCase() &&
    !/freehire/i.test(how) &&
    /link on company pages/i.test(how)
  );
}

/** Регистрируемый хост без www; пустая строка, если адрес не читается. */
export function siteHost(url: string | null | undefined): string {
  if (!url) return '';
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

/** Последние две метки хоста: careers.epam.com и epam.com — одна компания. */
export function rootDomain(host: string): string {
  return host.split('.').slice(-2).join('.');
}

function isOwnSite(url: string | null): boolean {
  const host = siteHost(url);
  return host !== '' && !ATS_HOSTS.test(host);
}

function isEmployerBoard(source: RegisteredVacancySource): boolean {
  return (
    source.type === 'career_site' || isAtsBoardSourceId(source.id) || Boolean(source.companyKey)
  );
}

function findCareerSite(
  company: DirectoryCompany,
  byDomain: ReadonlyMap<string, RegisteredVacancySource>,
): RegisteredVacancySource | undefined {
  for (const url of [company.careersUrl, company.websiteUrl]) {
    if (!isOwnSite(url)) continue;
    const found = byDomain.get(rootDomain(siteHost(url)));
    if (found) return found;
  }
  return undefined;
}

export const CAREERS_URL_BOARDS: readonly [RegExp, AtsProvider][] = [
  [/^https?:\/\/(?:job-)?boards(?:\.eu)?\.greenhouse\.io\/([\w-]+)/i, 'greenhouse'],
  [/^https?:\/\/jobs(?:\.eu)?\.lever\.co\/([\w.-]+)/i, 'lever'],
  [/^https?:\/\/jobs\.ashbyhq\.com\/([\w.-]+)/i, 'ashby'],
  [/^https?:\/\/apply\.workable\.com\/([\w-]+)/i, 'workable'],
  [/^https?:\/\/([\w-]+)\.recruitee\.com/i, 'recruitee'],
  [/^https?:\/\/(?:careers|jobs)\.smartrecruiters\.com\/([\w-]+)/i, 'smartrecruiters'],
  [/^https?:\/\/([\w-]+)\.breezy\.hr/i, 'breezy'],
  [/^https?:\/\/([\w-]+)\.pinpointhq\.com/i, 'pinpoint'],
  [/^https?:\/\/careers-([\w.-]+)\.icims\.com/i, 'icims'],
  [/^https?:\/\/jobs\.jobvite\.com\/([\w-]+)/i, 'jobvite'],
  [/^https?:\/\/([\w-]+)\.jobs\.personio\.(?:de|com)/i, 'personio'],
  [/^https?:\/\/(?!www\.)([\w-]+)\.bamboohr\.com/i, 'bamboohr'],
  [/^https?:\/\/(?!www\.)([\w-]+)\.teamtailor\.com/i, 'teamtailor'],
  [/^https?:\/\/(?!portal\.)([a-z0-9-]+)\.gupy\.io(?:\/|$)/i, 'gupy'],
  [/^https?:\/\/([a-z0-9-]+)\.careerplug\.com(?:\/|$)/i, 'careerplug'],
  [/^https?:\/\/([a-z0-9-]+)\.applytojob\.com(?:\/|$)/i, 'jazzhr'],
  [/^https?:\/\/([a-z0-9-]+)\.betterteam\.com(?:\/|$)/i, 'betterteam'],
  [/^https?:\/\/careers\.hireology\.com\/([\w-]+)/i, 'hireology'],
  [/^https?:\/\/([\w-]+)\.vagas\.solides\.com\.br/i, 'solides'],
  [/^https?:\/\/([a-z0-9-]+)\.pandape\.infojobs\.com\.br(?:\/|$)/i, 'pandape'],
  [/^https?:\/\/([a-z0-9-]+)\.pandape\.computrabajo\.com(?:\/|$)/i, 'pandapelatam'],
  [/^https?:\/\/jobs\.gohire\.io\/([a-z0-9-]+)(?:\/|$)/i, 'gohire'],
  [/^https?:\/\/(k[0-9]{3,7})\.coveto\.de(?:\/|$)/i, 'coveto'],
  [/^https?:\/\/(?:www\.)?recruiterflow\.com\/([a-z0-9-]+)(?:\/jobs)?(?:\/|$)/i, 'recruiterflow'],
  [/^https?:\/\/apply\.jobappnetwork\.com\/clients\/([1-9][0-9]*)(?:\/|$)/i, 'jobappnetwork'],
  [/^https?:\/\/myjobs\.adp\.com\/([a-z0-9._-]+)(?:\/|$)/i, 'adpmyjobs'],
  [/^https?:\/\/www\.applitrack\.com\/([a-z0-9_-]+)\/onlineapp\//i, 'applitrack'],
  [/^https?:\/\/www\.workstream\.us\/j\/([a-f0-9]{8})(?:\/|$)/i, 'workstream'],
  [/^https?:\/\/apply\.clearcompany\.com\/([a-z0-9._-]+)(?:\/|$)/i, 'hrmdirect'],
  [/^https?:\/\/jobs\.gusto\.com\/boards\/([a-z0-9-]+)/i, 'gusto'],
  [/^https?:\/\/([a-z0-9-]+)\.hire\.trakstar\.com(?:\/|$)/i, 'trakstar'],
  [/^https?:\/\/([a-z0-9.-]+\.factorial(?:hr)?\.[a-z.]+)(?:\/|$)/i, 'factorial'],
  [/^https?:\/\/([a-z0-9-]+)\.keka\.com\/careers(?:\/|$)/i, 'keka'],
  [/^https?:\/\/hrmos\.co\/pages\/([a-z0-9._-]+)\/jobs(?:\/|$)/i, 'hrmos'],
  [/^https?:\/\/([a-z0-9-]+)\.career\.softgarden\.de(?:\/|$)/i, 'softgarden'],
  [/^https?:\/\/([a-z0-9-]+)\.softgarden\.io(?:\/|$)/i, 'softgarden'],
  [/^https?:\/\/([a-z0-9.-]+\.(?:hiringthing\.com|prismhr-hire\.com|oasisrecruit\.com|verahr-hiring\.com|gnahiring\.com))(?:\/|$)/i, 'hiringthing'],
  [/^https?:\/\/(?:www\.)?careers-page\.com\/([a-z0-9._-]+)/i, 'manatal'],
  [/^https?:\/\/herp\.careers\/v1\/([a-z0-9-]+)(?:\/|$)/i, 'herp'],
  [/^https?:\/\/([a-z0-9-]+)\.applicantstack\.com(?:\/|$)/i, 'applicantstack'],
  [/^https?:\/\/([a-z0-9-]+)\.freshteam\.com(?:\/|$)/i, 'freshteam'],
  [/^https?:\/\/([a-z0-9.-]+\.(?:talent-soft\.com|profils\.org))(?:\/|$)/i, 'talentsoft'],
  [/^https?:\/\/([a-z0-9-]+)\.careers\.hibob\.com(?:\/|$)/i, 'hibob'],
  [/^https?:\/\/([a-z0-9-]+)\.easyapply\.co(?:\/|$)/i, 'gethired'],
  [/^https?:\/\/([a-z0-9-]+)\.traffit\.com(?:\/|$)/i, 'traffit'],
  [/^https?:\/\/([a-z0-9.-]+\.bizneo\.cloud)(?:\/|$)/i, 'bizneo'],
  [/^https?:\/\/([a-z0-9-]+)\.inhire\.app(?:\/|$)/i, 'inhire'],
  [/^https?:\/\/jobs\.bytedance\.com(?:\/|$)/i, 'feishujobs'],
  [/^https?:\/\/([a-z0-9-]+\.jobs\.feishu\.cn)(?:\/|$)/i, 'feishujobs'],

  [/^https?:\/\/([a-z0-9.-]+\.(?:dvinci-hr|dvinci-easy)\.com)(?:\/|$)/i, 'dvinci'],
  [/^https?:\/\/jobs\.gem\.com\/([\w-]+)/i, 'gem'],
  [
    /^https?:\/\/ats\.rippling\.com\/(?:[a-z]{2}-[a-z]{2}\/)?([\w-]+)(?:\/jobs)?(?:[/?#]|$)/i,
    'rippling',
  ],
  [/^https?:\/\/([\w.-]+\.avature\.net)\/(?:[a-z]{2}_[A-Z]{2}\/)?([^/?#]+)/i, 'avature'],
  [
    /^https?:\/\/app\.mokahr\.com\/(?:social-recruitment|campus_apply|campus-recruitment)\/([^/?#]+)\/(\d+)(?:[/?#]|$)/i,
    'mokahr',
  ],
];

/** Доска ATS из записи справочника, а если поля пусты — из адреса страницы вакансий. */
function isUkgReadyHost(host: string): boolean {
  const name = host.toLowerCase();
  return (
    name.endsWith('.saashr.com') ||
    name.endsWith('.entertimeonline.com') ||
    name.endsWith('.yourpayrollhr.com') ||
    name.endsWith('.mykronos.com') ||
    /^secure\.workforceready\.[a-z.]+$/i.test(name)
  );
}

function isUkgReadyBoard(board: string): boolean {
  const [host, tenant, ...rest] = board.split('/');
  return Boolean(
    host &&
      tenant &&
      rest.length === 0 &&
      isUkgReadyHost(host) &&
      /^[a-z0-9._-]+$/i.test(tenant),
  );
}

function ukgReadyBoardFromCareersUrl(raw: string | null): string | undefined {
  if (!raw) return undefined;
  try {
    const url = new URL(raw);
    const tenant = /^\/ta\/([^/]+)\.careers\/?$/i.exec(url.pathname)?.[1];
    if (!tenant || !isUkgReadyHost(url.hostname)) return undefined;
    return `${url.hostname.toLowerCase()}/${tenant.toLowerCase()}`;
  } catch {
    return undefined;
  }
}

function ukgProBoardFromCareersUrl(raw: string | null): string | undefined {
  if (!raw) return undefined;
  try {
    const url = new URL(raw);
    const host = url.hostname.toLowerCase();
    const parts = url.pathname.split('/').filter(Boolean);
    const supportedHost =
      host.endsWith('.ultipro.com') ||
      host.endsWith('.ultipro.ca') ||
      host.endsWith('.ultipro.net');
    if (!supportedHost || parts[1]?.toLowerCase() !== 'jobboard' || !parts[0] || !parts[2]) {
      return undefined;
    }
    return `${host}/${parts[0].toLowerCase()}/${parts[2].toLowerCase()}`;
  } catch {
    return undefined;
  }
}

function adpBoardFromCareersUrl(raw: string | null): string | undefined {
  if (!raw) return undefined;
  try {
    const url = new URL(raw);
    if (url.hostname.toLowerCase() !== 'workforcenow.adp.com') return undefined;
    const cid = url.searchParams.get('cid');
    const ccId = url.searchParams.get('ccId');
    return cid && ccId ? `${cid}:${ccId}`.toLowerCase() : undefined;
  } catch {
    return undefined;
  }
}

export function directoryBoard(
  company: DirectoryCompany,
): { provider: string; board: string } | undefined {
  const provider = company.atsProvider?.trim().toLowerCase();
  const board = company.atsSlug?.trim();
  if (provider && board) return { provider, board };
  const peopleSoft = /^https?:\/\/([^/?#]+)\/psc\/([^/]+)\/([^/]+)\/([^/]+)\/c\/HRS_HRAM_FL\.HRS_CG_SEARCH_FL\.GBL/i.exec(company.careersUrl ?? '');
  if (peopleSoft?.[1] && peopleSoft[2] && peopleSoft[3] && peopleSoft[4]) {
    return { provider: 'peoplesoft', board: `${peopleSoft[1].toLowerCase()}/${peopleSoft[2]}/${peopleSoft[3]}/${peopleSoft[4]}` };
  }
  // Parsed once and without throwing: most companies have no careers address.
  const url = company.careersUrl ? URL.parse(company.careersUrl) : null;
  if (url) {
    const host = url.hostname.toLowerCase();
    if (/^apply\.careers\./i.test(host)) {
      const domain = url.searchParams.get('domain')?.trim().toLowerCase() || rootDomain(host);
      if (domain && /^[a-z0-9.-]+$/.test(domain)) return { provider: 'eightfold', board: `${host}/${domain}` };
    }
  }
  if (url) {
    if (url.hostname.toLowerCase() === 'helixjobs.com') {
      const instance = url.searchParams.get('iid') ?? '';
      if (/^[1-9]\d*$/.test(instance)) return { provider: 'helixjobs', board: instance };
      const posting = /^([1-9]\d*)[Pp]\d+$/.exec(url.searchParams.get('prj') ?? '');
      if (posting?.[1]) return { provider: 'helixjobs', board: posting[1] };
    }
  }
  if (url) {
    const host = url.hostname.toLowerCase();
    const vendorHost = host.endsWith('.rexx-systems.com') || host.endsWith('.rexx-recruitment.com');
    const listingPage = /\/stellenangebote\.html$/i.test(url.pathname) &&
      (vendorHost || (url.searchParams.get('all') === '1' && url.searchParams.get('mode') === 'list'));
    if (listingPage) {
      const prefix = url.pathname.replace(/\/stellenangebote\.html$/i, '').replace(/\/$/, '');
      return { provider: 'rexx', board: host + prefix };
    }
  }
  if (url) {
    if (url.hostname.toLowerCase() === 'pulse.tenstreet.com') {
      const companyId = url.searchParams.get('company_id') ?? '';
      if (/^[0-9]+$/.test(companyId)) return { provider: 'tenstreet', board: companyId };
    }
  }
  if (url) {
    const host = url.hostname.toLowerCase();
    if (host === 'careers.pageuppeople.com') {
      const institution = url.pathname.split('/').filter(Boolean)[0] ?? '';
      if (/^[0-9]+$/.test(institution)) return { provider: 'pageup', board: institution };
    }
    if (host === 'jobs.northmemorial.com' && url.pathname.toLowerCase().startsWith('/nmh/en-us/')) {
      return { provider: 'pageup', board: '1023' };
    }
  }
  const adpBoard = adpBoardFromCareersUrl(company.careersUrl);
  if (adpBoard) return { provider: 'adp', board: adpBoard };
  const taleo = /^https?:\/\/([^/?#]+\.taleo\.net)\/careersection\/([^/?#]+)/i.exec(company.careersUrl ?? '');
  if (taleo?.[1] && taleo[2]) return { provider: 'taleo', board: `${taleo[1].toLowerCase()}/${taleo[2].toLowerCase()}` };
  const paycorUrl = company.careersUrl?.trim() ?? '';
  if (/^https?:\/\/recruitingbypaycor\.com\/career\//i.test(paycorUrl)) {
    try {
      const clientId = new URL(paycorUrl).searchParams.get('clientId');
      if (clientId && /^[0-9a-f]{32}$/i.test(clientId)) return { provider: 'paycor', board: clientId.toLowerCase() };
    } catch {
      // Ignore malformed direct career URLs.
    }
  }
  const gusto = /^https?:\/\/jobs\.gusto\.com\/boards\/([^/?#]+)/i.exec(company.careersUrl ?? '');
  if (gusto?.[1]) return { provider: 'gusto', board: decodeURIComponent(gusto[1]) };
  const oracle = /^https?:\/\/([^/]+)\/hcmUI\/CandidateExperience\/[^/]*\/sites\/([^/?#]+)/i.exec(company.careersUrl ?? '');
  if (oracle?.[1] && oracle[2]) return { provider: 'oracle', board: `${oracle[1].toLowerCase()}/${oracle[2]}` };
  const zoho = /^https?:\/\/([^/?#]+\.zohorecruit\.(?:com|eu))(?:\/|$)/i.exec(company.careersUrl ?? '');
  if (zoho?.[1]) return { provider: 'zohorecruit', board: zoho[1].toLowerCase() };
  const comeet = /^https?:\/\/(?:www\.)?comeet\.com\/jobs\/([^/?#]+)\/([^/?#]+)/i.exec(company.careersUrl ?? '');
  if (comeet?.[1] && comeet[2]) return { provider: 'comeet', board: `${comeet[1]}/${comeet[2]}`.toLowerCase() };
  const dayforce = /^https?:\/\/jobs\.dayforcehcm\.com\/[^/]+\/([^/?#]+)\/([^/?#]+)/i.exec(company.careersUrl ?? '');
  if (dayforce?.[1] && dayforce[2]) return { provider: 'dayforce', board: `${dayforce[1]}/${dayforce[2]}`.toLowerCase() };
  const ukgProBoard = ukgProBoardFromCareersUrl(company.careersUrl);
  if (ukgProBoard) return { provider: 'ukg', board: ukgProBoard };
  const ukgReadyBoard = ukgReadyBoardFromCareersUrl(company.careersUrl);
  if (ukgReadyBoard) return { provider: 'ukgready', board: ukgReadyBoard };
  for (const [pattern, fromUrl] of CAREERS_URL_BOARDS) {
    const match = pattern.exec(company.careersUrl ?? '');
    if (match?.[1]) {
      if (fromUrl === 'avature' || fromUrl === 'mokahr') {
        const second = match[2];
        if (fromUrl === 'avature' && /^(?:jobdetail|searchjobs|error)$/i.test(second ?? ''))
          continue;
        if (second)
          return { provider: fromUrl, board: encodeURIComponent(`${match[1]}/${second}`) };
        continue;
      }
      return { provider: fromUrl, board: match[1] };
    }
  }
  return undefined;
}

function isUkgProBoard(board: string): boolean {
  const [host, tenant, guid, ...extra] = board.split('/');
  return Boolean(
    host &&
      tenant &&
      guid &&
      extra.length === 0 &&
      (host.endsWith('.ultipro.com') || host.endsWith('.ultipro.ca') || host.endsWith('.ultipro.net')) &&
      /^[a-z0-9-]+$/i.test(tenant) &&
      /^[a-z0-9-]+$/i.test(guid),
  );
}

function companyAtsSource(
  company: DirectoryCompany,
  byId: ReadonlyMap<string, RegisteredVacancySource>,
): RegisteredVacancySource | undefined {
  const resolved = directoryBoard(company);
  if (!resolved) return undefined;
  const { provider, board } = resolved;
  if (!atsEvidenceAllows(company, provider, board)) return undefined;
  if (provider === 'workday' && board) return companyWorkdaySource(company, board, byId);
  if (!provider || !board || !KNOWN_PROVIDERS.has(provider)) return undefined;
  if (ATS_PROVIDERS.find((contract) => contract.provider === provider)?.blockedBoards?.[board.toLowerCase()])
    return undefined;
  if (provider === 'gupy' && /^\d+$/.test(board)) return undefined;
  if (provider === 'ukg' && !isUkgProBoard(board)) return undefined;
  if (provider === 'ukgready' && !isUkgReadyBoard(board)) return undefined;
  const id = atsBoardSourceId(provider as AtsProvider, board);
  const known = byId.get(id);
  if (known) return known.enabled ? known : undefined;
  const built = atsBoardSource({
    company: company.companyName,
    provider: provider as AtsProvider,
    board,
    publicUrl:
      company.atsPublicUrl ??
      atsPublicUrlFromCareers(provider, board, company.careersUrl) ??
      (provider === 'apploi' ? apploiPublicUrl(company.careersUrl) ?? undefined : undefined),
    jobs: 0,
    observedAt: '',
    lists: ['company_directory'],
  });
  return built.enabled ? built : undefined;
}

/** Apploi's numeric team id has a separate employer-facing page slug. */
function apploiPublicUrl(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (
      url.protocol !== 'https:' ||
      url.hostname.toLowerCase() !== 'apply-jobs.apploi.com' ||
      !/^\/jobs\/[a-z0-9][a-z0-9-]{0,127}\/?$/i.test(url.pathname)
    ) return null;
    return url.toString();
  } catch {
    return null;
  }
}

/** B628: доска Workday из справочника — слаг вида tenant/wdN/site, опрос адаптером Workday. */
const WORKDAY_SLUG = /^([a-z0-9-]+)\/(wd\d+)\/([A-Za-z0-9_-]+)$/i;

function companyWorkdaySource(
  company: DirectoryCompany,
  board: string,
  byId: ReadonlyMap<string, RegisteredVacancySource>,
): RegisteredVacancySource | undefined {
  const match = WORKDAY_SLUG.exec(board.trim());
  if (!match) return undefined;
  const [, rawTenant, wd, site] = match;
  const tenant = rawTenant.toLowerCase();
  const known = byId.get(workdaySourceId(tenant));
  if (known) return known.enabled ? known : undefined;
  return workdayBoardSource({
    company: company.companyName,
    tenant,
    host: `${tenant}.${wd.toLowerCase()}.myworkdayjobs.com`,
    site,
    jobs: 0,
    observedAt: '',
  });
}

function linkedinCompanySource(company: DirectoryCompany): RegisteredVacancySource | undefined {
  const orgId = company.linkedinOrgId?.trim();
  if (!orgId || !/^\d+$/.test(orgId)) return undefined;
  return {
    id: `${LINKEDIN_COMPANY_SOURCE_PREFIX}${company.companyKey}`,
    name: `${company.companyName} (LinkedIn)`,
    type: 'json_api',
    accessClass: 'open_web',
    market: 'Вакансии компании в LinkedIn (гостевой поиск по org_id)',
    addressStatus: 'live',
    enabled: true,
    targetUrl: `https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search?f_C=${orgId}&geoId=92000000`,
    refreshIntervalMinutes: LINKEDIN_COMPANY_REFRESH_MINUTES,
    itemsFoundTotal: 0,
    itemsActiveTotal: 0,
    linkedinOrgId: orgId,
    robotsOverride: {
      grantedBy: 'owner',
      grantedOn: '2026-11-08',
      basis:
        'Решение владельца B622: вакансии компании читаются гостевым поиском LinkedIn по org_id (f_C), без пула аккаунтов; 429 — пауза всего LinkedIn, а не пропуск.',
    },
  };
}

export const COMPANY_SITE_SOURCE_PREFIX = 'src-company-site-';
const COMPANY_SITE_REFRESH_MINUTES = 720;

/**
 * B628 — свой адрес вакансий из справочника становится источником общего
 * адаптера сайтов (JSON-LD, __NEXT_DATA__, встроенная ATS, разметка). Только
 * явный careers_url: главная страница сайта — не страница вакансий.
 */
function companySiteSource(
  company: DirectoryCompany,
  allowWebsite = false,
): RegisteredVacancySource | undefined {
  const url = company.careersUrl?.trim() || (allowWebsite ? company.websiteUrl?.trim() : '') || '';
  if (!isOwnSite(url) || !/^https?:\/\//i.test(url)) return undefined;
  return {
    id: `${COMPANY_SITE_SOURCE_PREFIX}${company.companyKey}`,
    // B817: the name of the company, not «<company> Careers»: the site adapter writes it into every vacancy.
    name: company.companyName,
    type: 'career_site',
    accessClass: 'open_web',
    market: 'Вакансии на сайте компании (справочник компаний)',
    addressStatus: 'live',
    enabled: true,
    targetUrl: url,
    refreshIntervalMinutes: COMPANY_SITE_REFRESH_MINUTES,
    itemsFoundTotal: 0,
    itemsActiveTotal: 0,
  };
}

function primaryFor(
  company: DirectoryCompany,
  byDomain: ReadonlyMap<string, RegisteredVacancySource>,
  byId: ReadonlyMap<string, RegisteredVacancySource>,
  allowWebsite: boolean,
): { kind: CompanyChannelKind; source: RegisteredVacancySource } | undefined {
  const site = findCareerSite(company, byDomain);
  if (site) return { kind: 'career_site', source: site };
  const ownSite = companySiteSource(company, allowWebsite);
  if (ownSite) return { kind: 'career_site', source: byId.get(ownSite.id) ?? ownSite };
  const ats = companyAtsSource(company, byId);
  if (ats) return { kind: 'company_ats', source: ats };
  const linkedin = linkedinCompanySource(company);
  return linkedin ? { kind: 'linkedin_company', source: linkedin } : undefined;
}

function indexCareerSites(
  registry: readonly RegisteredVacancySource[],
): Map<string, RegisteredVacancySource> {
  const byDomain = new Map<string, RegisteredVacancySource>();
  for (const source of registry) {
    if (source.type !== 'career_site' || !source.enabled) continue;
    const host = siteHost(source.targetUrl);
    if (host && !ATS_HOSTS.test(host)) byDomain.set(rootDomain(host), source);
  }
  return byDomain;
}

/**
 * PR #1525 site+ATS+LinkedIn secondary channels per company. Off by default:
 * on production they would multiply polled sources and let a bare website_url
 * qualify a company; switched on only with this env set to '1'.
 */
export const COMPANY_SECONDARY_CHANNELS_ENV = 'OPENQAREER_COMPANY_SECONDARY_CHANNELS';
/** Enables exact ATS, direct careers, and numeric LinkedIn sources without treating a homepage as a job source. */
export const VERIFIED_COMPANY_SOURCES_ENV = 'OPENQAREER_VERIFIED_COMPANY_SOURCES';

/** Чистый план: реестр плюс справочник → реестр с ярусами и основной канал каждой компании. */
export function planCompanyChannels(
  registry: readonly RegisteredVacancySource[],
  companies: readonly DirectoryCompany[],
  env: NodeJS.ProcessEnv = process.env,
): CompanyChannelPlan {
  if (env[VERIFIED_COMPANY_SOURCES_ENV] === '1') {
    return planWithSecondaryChannels(registry, companies, false);
  }
  return env[COMPANY_SECONDARY_CHANNELS_ENV] === '1'
    ? planWithSecondaryChannels(registry, companies, true)
    : planPrimaryChannels(registry, companies);
}

/** origin/main behaviour: one primary channel per company, nothing else is added. */
function planPrimaryChannels(
  registry: readonly RegisteredVacancySource[],
  companies: readonly DirectoryCompany[],
): CompanyChannelPlan {
  const byId = new Map(registry.map((source) => [source.id, source]));
  const byDomain = indexCareerSites(registry);
  const channels: CompanyChannel[] = [];
  const primaries = new Map<string, { companyKey: string; source: RegisteredVacancySource }>();
  for (const company of companies) {
    const primary = primaryFor(company, byDomain, byId, false);
    if (!primary || primaries.has(primary.source.id)) continue;
    primaries.set(primary.source.id, { companyKey: company.companyKey, source: primary.source });
    channels.push({
      companyKey: company.companyKey,
      companyName: company.companyName,
      kind: primary.kind,
      sourceId: primary.source.id,
    });
  }
  const tiered = registry.map((source): RegisteredVacancySource => {
    const primary = primaries.get(source.id);
    if (primary) return { ...source, channelTier: 1, companyKey: primary.companyKey };
    return { ...source, channelTier: isEmployerBoard(source) ? 2 : 3 };
  });
  const added = [...primaries.values()]
    .filter(({ source }) => !byId.has(source.id))
    .map(({ source, companyKey }): RegisteredVacancySource => ({
      ...source,
      channelTier: 1,
      companyKey,
    }));
  return { sources: [...tiered, ...added], channels };
}

function planWithSecondaryChannels(
  registry: readonly RegisteredVacancySource[],
  companies: readonly DirectoryCompany[],
  allowWebsite: boolean,
): CompanyChannelPlan {
  const byId = new Map(registry.map((source) => [source.id, source]));
  const byDomain = indexCareerSites(registry);
  const channels: CompanyChannel[] = [];
  const primaries = new Map<string, { companyKey: string; source: RegisteredVacancySource }>();
  const primarySourceByCompany = new Map<string, string>();
  const sourceCandidates = new Map<
    string,
    { companyKey: string; source: RegisteredVacancySource; channelTier: 1 | 2 | 3 }
  >();

  for (const company of companies) {
    const primary = primaryFor(company, byDomain, byId, allowWebsite);
    const site = findCareerSite(company, byDomain) ?? companySiteSource(company, allowWebsite);
    const ats = companyAtsSource(company, byId);
    const linkedin = linkedinCompanySource(company);

    if (primary && !primarySourceByCompany.has(company.companyKey)) {
      const currentOwner = sourceCandidates.get(primary.source.id);
      if (!currentOwner || currentOwner.companyKey === company.companyKey) {
        primarySourceByCompany.set(company.companyKey, primary.source.id);
        if (!primaries.has(primary.source.id)) {
          primaries.set(primary.source.id, {
            companyKey: company.companyKey,
            source: primary.source,
          });
          channels.push({
            companyKey: company.companyKey,
            companyName: company.companyName,
            kind: primary.kind,
            sourceId: primary.source.id,
          });
        }
      }
    }

    for (const candidate of [site, ats, linkedin]) {
      if (!candidate?.enabled) continue;
      const existing = sourceCandidates.get(candidate.id);
      if (existing) {
        if (
          candidate.id === primarySourceByCompany.get(company.companyKey) &&
          existing.companyKey === company.companyKey
        ) {
          sourceCandidates.set(candidate.id, { ...existing, channelTier: 1 });
        }
        continue;
      }
      sourceCandidates.set(candidate.id, {
        companyKey: company.companyKey,
        source: byId.get(candidate.id) ?? candidate,
        channelTier:
          candidate.id === primarySourceByCompany.get(company.companyKey)
            ? 1
            : isEmployerBoard(candidate)
              ? 2
              : 3,
      });
    }
  }

  const tiered = registry.map((source): RegisteredVacancySource => {
    const candidate = sourceCandidates.get(source.id);
    const primary = primaries.get(source.id);
    if (primary) return { ...source, channelTier: 1, companyKey: primary.companyKey };
    if (candidate)
      return { ...source, channelTier: candidate.channelTier, companyKey: candidate.companyKey };
    return { ...source, channelTier: isEmployerBoard(source) ? 2 : 3 };
  });
  const known = new Set(byId.keys());
  const added = [...sourceCandidates.values()]
    .filter(({ source }) => !known.has(source.id))
    .map(
      ({ source, companyKey, channelTier }): RegisteredVacancySource => ({
        ...source,
        channelTier,
        companyKey,
      }),
    );
  return { sources: [...tiered, ...added], channels };
}

interface DirectoryRow {
  company_key: string;
  company_name: string;
  website_url: string | null;
  careers_url: string | null;
  linkedin_org_id: string | null;
  ats_provider: string | null;
  ats_slug: string | null;
  evidence: string | null;
}

/**
 * Только чтение: активные компании справочника, у которых есть что опрашивать
 * (B644: 140 тыс. имён из каталога freehire без досок не читаются при старте).
 * Без таблицы — пустой список.
 */
export function readDirectoryCompanies(database: DatabaseSync): readonly DirectoryCompany[] {
  const table = database
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'company_directory'")
    .get();
  if (!table) return [];
  const rows = database
    .prepare(
      `SELECT company_key, company_name, website_url, careers_url, linkedin_org_id,
              ats_provider, ats_slug, evidence
         FROM company_directory WHERE status = 'active'
          AND (ats_provider IS NOT NULL OR careers_url IS NOT NULL OR website_url IS NOT NULL OR linkedin_org_id IS NOT NULL)
        ORDER BY company_key`,
    )
    .all() as unknown as DirectoryRow[];
  return rows.map((row) => ({
    companyKey: row.company_key,
    companyName: row.company_name,
    websiteUrl: row.website_url,
    careersUrl: row.careers_url,
    linkedinOrgId: row.linkedin_org_id,
    atsProvider: row.ats_provider,
    atsSlug: row.ats_slug,
    atsPublicUrl: null,
    evidence: row.evidence,
  }));
}
