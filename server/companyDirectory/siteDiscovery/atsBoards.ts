/**
 * B627: ATS boards of a company — found as links on its own pages, checked by
 * the provider's public API. A board counts only when the API lists jobs.
 */
import { ATS_PROVIDERS, atsBoardEndpoint, type AtsProvider } from '../../vacancies/atsBoardAdapters';
import { fetchWithStealthFallback } from '../../vacancies/jobspyAdapters';
import { inploiCredentials, unflattenNuxtPayload } from '../../vacancies/freehire/atsFamilies';
import { createFeedClient } from '../../vacancies/freehire/feedClient';
import {
  boardJobsExtended,
  countExtendedJobs,
  extendedBoardApi,
  isExtendedProvider,
} from './atsBoardsExtended';
import { guardFetch, publicFetch } from '../../connectors/publicFetch';
import { avatureBoardParts, mokahrBoardParts } from '../../vacancies/atsBoardExternalProviders';

export type DiscoveredProvider = AtsProvider | 'workday' | 'dou';

export interface BoardCandidate {
  readonly provider: DiscoveredProvider;
  readonly slug: string;
  readonly publicUrl?: string;
}

/**
 * B646: hosts and reserved labels follow freehire `internal/ingest/atsboard`
 * (MIT, Copyright (c) 2026 freehire contributors, see NOTICE) for the providers we poll.
 * The third item prefixes the slug the way our adapter addresses the board.
 */
const LINK_PATTERNS: readonly (readonly [RegExp, DiscoveredProvider, string?])[] = [
  [/jobboard\.catch-talents\.de\/companies\/([0-9]+)(?:\/jobs|\/|[?#\s]|$)/gi, 'catchtalents'],
  [/cleverstaff\.net\/hr\/public\/getAllOpenVacancy\?[^"' \s]*?alias=([a-z0-9][a-z0-9-]*)/gi, 'cleverstaff'],
  [/(?:job-)?boards(?:\.eu)?\.greenhouse\.io\/(?:embed\/job_board(?:\/js)?\?for=)?([\w-]+)/gi, 'greenhouse'],
  [/boards-api\.greenhouse\.io\/v1\/boards\/([\w-]+)/gi, 'greenhouse'],
  [/jobs\.lever\.co\/([\w.-]+)/gi, 'lever'],
  [/jobs\.eu\.lever\.co\/([\w.-]+)/gi, 'lever', 'eu-'],
  [/jobs\.ashbyhq\.com\/([\w.-]+)/gi, 'ashby'],
  [/([a-z0-9-]+\.careers\.[a-z0-9.-]+)(?:[^"'\s]*?[?&]domain=([a-z0-9.-]+))?/gi, 'eightfold'],
  [/(jobs\.bytedance\.com|[a-z0-9-]+\.jobs\.feishu\.cn)/gi, 'feishujobs'],
  [/apply\.workable\.com\/([\w-]+)/gi, 'workable'],
  [/([\w-]+)\.recruitee\.com/gi, 'recruitee'],
  [/(?:careers|jobs)\.smartrecruiters\.com\/oneclick-ui\/company\/([\w-]+)/gi, 'smartrecruiters'],
  [/(?:careers|jobs)\.smartrecruiters\.com\/([\w-]+)/gi, 'smartrecruiters'],
  // B643-9: the job-alerts widget names the company only in `dcr_ci` (Smiths Group).
  [/smartrecruiters\.com\/widget\/[^"'\s]*?dcr_ci=([\w-]+)/gi, 'smartrecruiters'],
  [/([\w-]+)\.breezy\.hr/gi, 'breezy'],
  [/([a-z0-9-]+)\.easyapply\.co\/rss/gi, 'gethired'],
  [/([a-z0-9.-]+\.bizneo\.cloud)/gi, 'bizneo'],
  [/([a-z0-9-]+)\.inhire\.app/gi, 'inhire'],
  [/(k[0-9]{3,7})\.coveto\.de/gi, 'coveto'],
  [/api\.digitalrecruiters\.com\/careers\/v1\/careers-sites\/([a-z0-9.-]+)/gi, 'digitalrecruiters'],
  [/api\.digitalrecruiters\.com\/public\/v1\/careers-site\/job-ads\?[^"'\s]*?domainName=([a-z0-9.-]+)/gi, 'digitalrecruiters'],
  [/([a-z0-9.-]+\.(?:dvinci-hr|dvinci-easy)\.com)/gi, 'dvinci'],
  [/herp\.careers\/v1\/([a-z0-9-]+)/gi, 'herp'],
  [/([a-z0-9-]+)\.careers\.hibob\.com/gi, 'hibob'],
  [/helixjobs\.com\/_\/jobad\?(?:[^"'\s]*?&)?prj=([1-9][0-9]*)[Pp][0-9]+/gi, 'helixjobs'],
  [/helixjobs\.com\/_\/joblist\?[^"'\s]*[?&]iid=([1-9][0-9]*)/gi, 'helixjobs'],
  [/([a-z0-9.-]+\.rexx-systems\.com)/gi, 'rexx'],
  [/([a-z0-9-]+)\.applicantstack\.com/gi, 'applicantstack'],
  [/([a-z0-9-]+)\.freshteam\.com/gi, 'freshteam'],
  [/([a-z0-9.-]+\.(?:talent-soft\.com|profils\.org))/gi, 'talentsoft'],
  [/pulse\.tenstreet\.com\/share_app_(?:index|show_active_jobs)\.php\?[^"'\s]*?company_id=([0-9]+)/gi, 'tenstreet'],
  [/([a-z0-9-]+)\.traffit\.com/gi, 'traffit'],
  [/([a-z0-9.-]+\.rexx-recruitment\.com)/gi, 'rexx'],
  [/recruiterflow\.com\/(?!api(?:\/|$)|assets(?:\/|$)|blog(?:\/|$)|careers(?:\/|$)|jobs(?:\/|$))([a-z0-9-]+)(?:\/|$)/gi, 'recruiterflow'],
  [/([\w-]+)\.pinpointhq\.com/gi, 'pinpoint'],
  [/([\w-]+)\.jobs\.personio\.(?:de|com)/gi, 'personio'],
  [/((?:[a-z0-9-]+\.)?(?:gr8people\.com|workgr8\.com))/gi, 'gr8people'],
  [/([a-z0-9-]+)\.greythr\.com/gi, 'greythr'],
  [/([\w-]+)\.bamboohr\.com/gi, 'bamboohr'],
  [/(?:app\.dover\.com\/(?:apply|jobs)|jobs\.dover\.com)\/([a-z0-9][a-z0-9-]*)/gi, 'dover'],
  [/([a-z0-9-]+\.darwinbox\.(?:in|com))/gi, 'darwinbox'],
  [/([a-z0-9.-]+\.[a-z]{2,})\/live-jobs\.xml/gi, 'eploy'],
  [/([a-z0-9-]+\.eploy\.net)/gi, 'eploy'],
  [/([a-z0-9-]+\.app\.beesite\.de)/gi, 'beesite'],
  [/api\.hr-manager\.net\/(?:jobportal|JobPortal)\.svc\/([A-Za-z0-9_-]+)(?:\/positionlist\/json)?/gi, 'hrmanager'],
  [/harri\.com\/([a-z0-9][a-z0-9-]*)\/job\/[0-9]+/gi, 'harri'],
  [/gateway\.harri\.com\/core\/api\/v1\/profile\/slug\/([a-z0-9][a-z0-9-]*)/gi, 'harri'],
  [/([a-z0-9.-]+\.paradox\.ai)\/co\/([a-z0-9_.-]+)/gi, 'paradox'],
  [/(?:www\.)?(governmentjobs\.com|schooljobs\.com)\/careers\/([a-z0-9][a-z0-9-]*)/gi, 'neogov'],
  [/([a-z0-9-]+)\.onlyfy\.jobs/gi, 'onlyfy'],
  [/data-client-id=["']([a-f0-9]{32})["']/gi, 'talentclue'],
  [/([a-z0-9-]+)\.talentstorm\.de/gi, 'talentstorm'],
  [/([a-z0-9-]+)\.viterbit\.site/gi, 'viterbit'],
  [/(join\.ventionteams\.com)/gi, 'vention'],
  [/jobs\.compleo\.app\/([a-z0-9][a-z0-9-]*)\/jobdetail\/[A-Za-z0-9]+/gi, 'compleo'],
  [/([a-z0-9.-]+\.[a-z]{2,})\/jobs\/rss/gi, 'earcu'],
  [/(careers\.epam\.com)\/en\/vacancy\/[^/?#\s]+/gi, 'epam'],
  [/([a-z0-9.-]+\.[a-z]{2,})\/job\/[0-9]+-[a-z0-9-]+/gi, 'wpyoast'],
  [/([a-z0-9-]+)\.inhroffice\.com/gi, 'hroffice'],
  [/jobs\.friend\.work\/([a-z0-9][a-z0-9_-]*)(?:\/[0-9]+|\/|[?#\s]|$)/gi, 'friendwork'],
  [/([a-z0-9-]+)\.hurma\.work/gi, 'hurma'],
  [/(?:https?:\/\/|\/\/)(?!api\.)([a-z0-9-]+)\.kenjo\.io/gi, 'kenjo'],
  [/jobs\.polymer\.co\/([a-z0-9][a-z0-9-]*)(?:\/|[?#\s]|$)/gi, 'polymer'],
  [/(?:https?:\/\/|\/\/)(?!api\.)([a-z0-9][a-z0-9-]*)\.recruitify\.ai(?:\/|$)/gi, 'recruitify'],
  [/careers\.werecruit\.io\/([a-z]{2})\/([a-z0-9][a-z0-9-]*)(?:\/|[?#\s]|$)/gi, 'werecruit'],
  [/([a-z0-9-]+)\.portaldetalentos\.senior\.com\.br\/vacancy\/[0-9]+/gi, 'senior'],
  [/app\.idealtraits\.com\/company\/([A-Za-z0-9+/=]+)\/careers(?:\/|[?#\s]|$)/gi, 'idealtraits'],
  [/app\.trinethire\.com\/companies\/([0-9]+(?:-[a-z0-9-]+)?)\/jobs\/[0-9]+/gi, 'trinethire'],
  [/([a-z0-9-]+)\.epreselec\.com/gi, 'epreselec'],
  [/jobs\.recrutei\.com\.br\/([a-z0-9][a-z0-9-]*)(?:\/|[?#\s]|$)/gi, 'recrutei'],
  [/((?:www|vr)\.mein-check-in\.de)\/([a-z0-9][a-z0-9_-]*)(?:\/position-[0-9]+|\/|[?#\s]|$)/gi, 'meincheckin'],
  [/([a-z0-9-]+)\.spark\.work\/(?:career\/job\/[0-9]+|career)(?:\/|[?#\s]|$)/gi, 'spark'],
  [/([a-z0-9-]+)\.hcshiring\.com/gi, 'hcshiring'],
  [/([a-z0-9-]+)\.njoyn\.com\/([a-z0-9_-]+)\/xweb\/xweb\.asp\?[^"'\\s]*?clid=([0-9]+)/gi, 'njoyn'],
  [/jobpage\.cvwarehouse\.com\/\?[^"'\\s]*?companyGuid=([a-f0-9-]{36})/gi, 'cvwarehouse'],
  [/([a-z0-9.-]+\.brassring\.com)\/TGnewUI\/Search\/Home\/Home\?[^"'\\s]*?partnerid=([0-9]+)[^"'\\s]*?siteid=([0-9]+)/gi, 'brassring'],
  [/(career\.luxoft\.com)\/jobs(?:\/[^/?#\\s]*-[0-9]+)?/gi, 'luxoft'],
  [/([a-z0-9-]+)\.potok\.io\/open\/jobs\/(?:[0-9]+|\/|[?#\\s]|$)/gi, 'potok'],
  [/([a-z0-9.-]+\.[a-z]{2,})\/Vacancies\/[0-9]+\/Description\/[0-9]+/gi, 'umantis'],
  [/Code\.ashx\?[^"'\\s]*?cfg=([a-f0-9]{32})/gi, 'erecruiter'],
  [/(?:https?:\/\/|\/\/)((?:[a-z0-9-]+\.)*app\.loxo\.co)\/([a-z0-9][a-z0-9-]*)(?:\/job\/[A-Za-z0-9=_-]+|\/|[?#\s]|$)/gi, 'loxo'],
  [/app\.higherme\.com\/careers\/([a-f0-9]{13})/gi, 'higherme'],
  [/([a-z0-9-]+)\.career\.velorahr\.com\/([^/?#\s]+)-([1-9][0-9]{0,8})(?:[/?#\s]|$)/gi, 'velorahr'],
  [/jobs\.talenthr\.io\/([a-z0-9][a-z0-9-]*)/gi, 'talenthr'],
  [/([a-z0-9-]+)\.careers-page\.com/gi, 'careerspage'],
  [/([a-z0-9-]+)\.hiringroom\.com/gi, 'hiringroom'],
  [/(briefhq\.ai\/careers(?:\/|$))/gi, 'briefhq'],
  [/www\.livehire\.com\/careers\/([a-z0-9][a-z0-9_-]*)/gi, 'livehire'],
  [/([a-z0-9-]+)\.hirehive\.com/gi, 'hirehive'],
  [/([a-z0-9-]+)\.jobspage\.co/gi, 'jobspage'],
  [/tbe\.taleo\.net\/ats\/servlet\/Rss\?[^"' \s]*?org=([A-Za-z0-9_]+)[^"' \s]*?[&]cws=([0-9]+)/gi, 'taleobe'],
  [/([a-z0-9.-]+\.[a-z]{2,}(?:\/[a-z0-9._-]+)*)\/index\.php\?[^"'\s]*m=careers[^"'\s]*p=showAll/gi, 'opencats'],
  [/([a-z0-9-]+)\.easycruit\.com/gi, 'easycruit'],
  [/public-rest([0-9]+)\.bullhornstaffing\.com\/rest-services\/([A-Za-z0-9]+)/gi, 'bullhorn'],
  [/([a-z0-9.-]+\.[a-z]{2,})\/search\?data=/gi, 'beesite'],
  [/([a-z0-9.-]+\.[a-z]{2,})\/careers\/\d+\/jobs\/\d+/gi, 'catsone'],
  [/([a-z0-9-]+\.catsone\.com)/gi, 'catsone'],
  [/([a-z0-9.-]+\.[a-z]{2,}(?:\/[a-z]{2})?)\/jobs\/(?:detail\/)?[^/"'?#\s]+-\d+/gi, 'odoo'],
  [/([a-z0-9-]+)\.concludis\.de/gi, 'concludis'],
  [/([a-z0-9.-]+\.[a-z]{2,})\/jobs\/[^/?#\s]+-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, 'clinch'],
  [/([a-z0-9.-]+\.[a-z]{2,}(?:\/[a-z]{2}(?:-[a-z]{2})?)?)\/search-jobs(?:\/results)?/gi, 'talentbrew'],
  [/([a-z0-9-]+)\.enlizt\.me/gi, 'enlizt'],
  [/([a-z0-9-]+)\.likeit\.fi/gi, 'likeit'],
  [/([a-z0-9-]+)\.talentlyft\.com/gi, 'talentlyft'],
  [/([a-z0-9-]+)\.career\.emply\.com/gi, 'emply'],
  [/([a-z0-9.-]+\.[a-z]{2,})\/api\/integration\/vacancy\/get-page/gi, 'emply'],
  [/services\.employmenthero\.com\/ats\/api\/v1\/career_page\/organisations\/([a-z0-9]+(?:-[a-z0-9]+)*)/gi, 'employmenthero'],
  [/([a-z0-9.-]+\.[a-z]{2,})\/rss\/adverts\/latest\.aspx/gi, 'firefish'],
  [/jobs\.appone\.com\/(?!api(?:\/|$)|assets(?:\/|$))([a-z0-9][a-z0-9_-]*)/gi, 'appone'],
  [/careers\.flatchr\.io\/(?:[a-z]{2}\/)?company\/([a-z0-9][a-z0-9-]*)(?:\.json|\/|[?#\s]|$)/gi, 'flatchr'],
  [/app\.beehire\.com\/users\/getPublicCampaigns\/([a-z0-9][a-z0-9_-]*)/gi, 'beehire'],
  [/careers\.jobscore\.com\/(?:careers|jobs)\/([a-z0-9][a-z0-9-]*)/gi, 'jobscore'],
  [/(?:jobs|app)\.pyjamahr\.com\/([a-z0-9][a-z0-9-]*)/gi, 'pyjamahr'],
  [/jobs\.workable\.com\/companies?\/([A-Za-z0-9]+)/gi, 'workablemarketplace'],
  [/jobs\.quickin\.io\/([a-z0-9][a-z0-9_-]*)/gi, 'quickin'],
  [/([a-z0-9-]+)\.peopleforce\.io/gi, 'peopleforce'],
  [/([a-z0-9-]+)\.homerun\.co/gi, 'homerun'],
  [/([\w-]+)\.teamtailor\.com/gi, 'teamtailor'],
  [/careers\.pageuppeople\.com\/([0-9]+)\/cw\/en\/job\//gi, 'pageup'],
  [/(jobs\.northmemorial\.com)\/nmh\/en-us\/job\//gi, 'pageup'],
  [/([a-z0-9][a-z0-9.-]*\.hrdepartment\.com)\/hrsmart\/ats\/(?:JobSearch\/viewAll|Posting\/view\/\d+)/gi, 'hrsmart'],
  [/([a-z0-9-]+)\.selfrecruit\.ge\/(?:vacancies\/\d+|[0-9a-f-]{36})(?:[/?#\s]|$)/gi, 'selfrecruit'],
  [/(www\.rapyd\.net)\/company\/careers(?:-search|\/positions\/)/gi, 'rapyd'],
  [/([a-z0-9-]+\.intervieweb\.it)\/jobs\/[^/?#]*-\d+\//gi, 'intervieweb'],
  [/www\.inploi\.com\/company\/([a-z0-9][a-z0-9-]*)\/search/gi, 'inploi'],
  [/ohws\.prospective\.ch\/public\/v1\/medium\/([1-9][0-9]{0,9})\/jobs/gi, 'prospective'],
  [/ats\.talentadore\.com\/positions\/([a-z0-9_-]+)\/json\?v=2/gi, 'talentadore'],
  [/ats\.talentadore\.com\/positions\/([a-z0-9_-]+)\/json\?v=2/gi, 'talentadore'],
  [/vouch\.careers\/companies\/([a-z0-9][a-z0-9-]{0,127})(?:\/|[?#\s]|$)/gi, 'vouch'],
  [/([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9]))\.talentglade\.com\/apply\/[0-9a-f]{32}(?:[/?#\s]|$)/gi, 'talentglade'],
  [/(itechartgroup\.by)\/job-openings\/[a-z0-9-]+(?:[/?#\s]|$)/gi, 'itechart'],
  [/apply-jobs\.apploi\.com\/jobs\/([a-z0-9][a-z0-9-]{0,127})(?:\/|[?#\s]|$)/gi, 'apploi'],
  [/([a-z0-9.-]+\.[a-z]{2,})\/psc\/([^/]+)\/([^/]+)\/([^/]+)\/c\/HRS_HRAM_FL\.HRS_CG_SEARCH_FL\.GBL/gi, 'peoplesoft'],
  [/jobs\.deel\.com\/([a-z0-9][a-z0-9-]*)\/job-details\/[^/]+\/overview/gi, 'deel'],
  [/recruit\.hirebridge\.com\/v3\/CareerCenter\/v2\/details\.aspx\?[^"'\s]*?cid=([0-9]+)/gi, 'hirebridge'],
  [/([a-z0-9-]+)\.hireclick\.com\/jb\/[^/]+\/view\/[0-9]+/gi, 'hireclick'],
  [/([a-z0-9-]+)\.oorwin\.com\/careers\/index\.html#\/job\/details\/[a-f0-9]{40}/gi, 'oorwin'],
  [/jobs\.humanbit\.ai\/([a-z0-9][a-z0-9-]*)(?:\/jobs\/[a-z0-9-]+)?/gi, 'humanbit'],
  [/([a-z0-9-]+)\.scalis\.ai\/jobs(?:\?|\/|[\s"']|$)/gi, 'scalis'],
  [/([a-z0-9-]+)\.huntflow\.io\/(?:vacancy\/|_payload\.json)/gi, 'huntflow'],
  [/app\.ismartrecruit\.com\/openJobWebsite\?[^"'\s]*?tenantId=E7p([A-Za-z0-9%+/=_-]+)Q9e/gi, 'ismartrecruit'],

  [/jobs\.gem\.com\/([\w-]+)(?:\/|$)/gi, 'gem'],
  [/ats\.rippling\.com\/(?:[a-z]{2}-[a-z]{2}\/)?([\w-]+)(?:\/jobs)?(?:[/?#]|$)/gi, 'rippling'],
  [
    /app\.mokahr\.com\/(?:social-recruitment|campus_apply|campus-recruitment)\/([\w.-]+\/\d+)/gi,
    'mokahr',
  ],
  [/([\w.-]+\.avature\.net\/(?:[a-z]{2}_[A-Z]{2}\/)?[\w-]+)/gi, 'avature'],
];
// Platform's own hosts and paths, never a tenant (freehire board_platform.go platformLabels).
const NOT_A_SLUG =
  /^(embed|api|www|jobs|careers|app|static|assets|js|css|v1|search|widget|job_board|cdn|oneclick-ui|dashboard|admin|support|help|blog|docs|tt)$/i;
const AVATURE_NON_BOARD_PATH = /^(?:jobdetail|searchjobs|error)$/i;
const MAX_CANDIDATES = 6;

export const PROVIDER_NAMES: ReadonlySet<string> = new Set(LINK_PATTERNS.map(([, p]) => p));

function nextFlightText(html: string): string | null {
  const chunks = [...html.matchAll(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g)];
  if (chunks.length === 0) return null;
  try {
    return chunks.map((match) => JSON.parse(match[1] ?? '') as string).join('');
  } catch {
    return null;
  }
}

function flightArrayCount(flight: string, key: string, open: '[' | '{'): number {
  const opening = open;
  const closing = open === '[' ? ']' : '}';
  const keyAt = flight.indexOf(key);
  const start = keyAt < 0 ? -1 : flight.indexOf(opening, keyAt);
  if (start < 0) return -1;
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
    else if (char === opening) depth += 1;
    else if (char === closing && --depth === 0) {
      try {
        const value = JSON.parse(flight.slice(start, index + 1)) as unknown;
        if (Array.isArray(value)) return value.length;
        const results = value && typeof value === 'object' && !Array.isArray(value)
          ? (value as Record<string, unknown>).results
          : undefined;
        return Array.isArray(results) ? results.length : -1;
      } catch {
        return -1;
      }
    }
  }
  return -1;
}

function discoveredSlug(provider: DiscoveredProvider, raw: string, prefix: string): string | null {
  if (!raw || NOT_A_SLUG.test(raw)) return null;
  if (provider === 'avature') {
    try {
      const parts = decodeURIComponent(raw).split('/');
      const path = /^[a-z]{2}_[A-Z]{2}$/i.test(parts[1] ?? '') ? parts[2] : parts[1];
      if (!path || AVATURE_NON_BOARD_PATH.test(path)) return null;
      const board = encodeURIComponent(`${parts[0]}/${path}`);
      return avatureBoardParts(board) ? `${prefix}${board}` : null;
    } catch {
      return null;
    }
  }
  if (provider === 'mokahr') {
    const board = encodeURIComponent(raw);
    return mokahrBoardParts(board) ? `${prefix}${board}` : null;
  }
  return `${prefix}${raw}`;
}

/** Boards linked from page HTML, first seen first, without duplicates. */
function idealtraitsBoardId(encoded: string): string {
  try {
    const decoded = atob(encoded);
    return /^[1-9][0-9]*$/.test(decoded) ? decoded : encoded;
  } catch {
    return encoded;
  }
}

function ismartRecruitBoardId(encoded: string): string {
  try {
    const token = decodeURIComponent(encoded).replace(/-/g, '+').replace(/_/g, '/');
    const base64 = token.replace(/=/g, '');
    const padded = base64 + '='.repeat((4 - base64.length % 4) % 4);
    const board = Buffer.from(padded, 'base64').toString('utf8');
    return /^[a-z0-9.-]+_[a-z0-9._-]+$/i.test(board) ? board : '';
  } catch {
    return '';
  }
}

function apploiTeamId(html: string): string {
  const profile = /"team_id"\s*:\s*([1-9][0-9]{0,11})\s*,\s*"teams_to_show"\s*:\s*"([0-9,]+)"/i.exec(html);
  if (!profile?.[1] || !profile[2]) return '';
  return profile[2].split(',').includes(profile[1]) ? profile[1] : '';
}

export function boardsFromHtml(html: string): readonly BoardCandidate[] {
  const found: BoardCandidate[] = [];
  for (const [pattern, provider, prefix = ''] of LINK_PATTERNS) {
    for (const match of html.matchAll(pattern)) {
      const raw = match[1] ?? '';
      if (!raw || NOT_A_SLUG.test(raw)) continue;
      const slug = provider === 'avature' || provider === 'mokahr'
        ? discoveredSlug(provider, raw, prefix)
        : provider === 'apploi'
        ? apploiTeamId(html)
        : provider === 'eightfold'
          ? `${raw}/${match[2] ?? raw.split('.').slice(-2).join('.')}`
          : provider === 'pageup' && raw === 'jobs.northmemorial.com'
            ? '1023'
            : provider === 'paradox' && match[2]
            ? `${raw}/${match[2]}`
            : provider === 'neogov' && match[2]
              ? `${raw}/${match[2]}`
            : provider === 'taleobe' && match[2]
            ? `${raw}:${match[2]}`
            : provider === 'bullhorn' && match[2]
              ? `${raw}:${match[2]}`
              : provider === 'meincheckin' && match[2]
                ? match[2]
                : provider === 'brassring' && match[2] && match[3]
                ? `${raw}?partnerid=${match[2]}&siteid=${match[3]}`
                : provider === 'njoyn' && match[2] && match[3]
                ? `${raw}/${match[2]}/${match[3]}`
                : provider === 'loxo' && match[2]
                ? `${raw}/${match[2]}`
                : provider === 'werecruit' && match[2]
                ? `${raw}/${match[2]}`
                : provider === 'higherme'
                ? raw.toLowerCase()
                : provider === 'idealtraits'
                ? idealtraitsBoardId(raw)
                : provider === 'ismartrecruit'
                ? ismartRecruitBoardId(raw)
                : provider === 'peoplesoft' && match[2] && match[3] && match[4]
                ? `${raw}/${match[2]}/${match[3]}/${match[4]}`
                : provider === 'velorahr' && match[3]
                  ? match[3]
                  : `${prefix}${raw}`;
      if (!slug) continue;
      if (found.some((c) => c.provider === provider && c.slug.toLowerCase() === slug.toLowerCase()))
        continue;
      found.push({
        provider,
        slug,
        ...(provider === 'apploi'
          ? { publicUrl: `https://apply-jobs.apploi.com/jobs/${encodeURIComponent(raw)}` }
          : {}),
      });
    }
  }
  return found.slice(0, MAX_CANDIDATES);
}

const SLUG = /^[\w.-]{2,80}$/;

function validBoardSlug(candidate: BoardCandidate): boolean {
  if (candidate.provider === 'avature') return avatureBoardParts(candidate.slug) !== null;
  if (candidate.provider === 'mokahr') return mokahrBoardParts(candidate.slug) !== null;
  return SLUG.test(candidate.slug);
}

function boardApi(candidate: BoardCandidate): string {
  const s = encodeURIComponent(candidate.slug);
  switch (candidate.provider) {
    case 'concludis':
      return 'https://' + encodeURIComponent(candidate.slug) + '.concludis.de/prj/lst/a181a603769c1f98ad927e7367c7aa51/GesamtlisteOffenePositionen.htm?page=1';
    case 'clinch':
      return 'https://' + candidate.slug + '/sitemap.xml';
    case 'eploy':
      return 'https://' + candidate.slug + '/live-jobs.xml';
    case 'beesite': {
      const data = encodeURIComponent(JSON.stringify({ LanguageCode: 'EN', SearchParameters: { FirstItem: 1, CountItem: 100 } }));
      return 'https://' + candidate.slug + '/search?data=' + data;
    }
    case 'catchtalents':
      return 'https://api.catch-talents.de/jobboard/companies/' + encodeURIComponent(candidate.slug) + '/jobs?offset=0&limit=25';
    case 'catsone':
      return 'https://' + candidate.slug + '/careers';
    case 'odoo':
      return 'https://' + candidate.slug + '/jobs';
    case 'talentbrew':
      return 'https://' + candidate.slug + '/search-jobs/results?CurrentPage=1&RecordsPerPage=100&ActiveFacetID=0&TotalContentResults=&Distance=50&RadiusUnitType=0&Keywords=&Location=&ShowRadius=False&IsPagination=False&CustomFacetName=&FacetTerm=&FacetType=0&SearchResultsModuleName=Search+Results&SortCriteria=0&SortDirection=0&SearchType=5&PostalCode=&ResultsType=0&fc=&fl=&fcf=&afc=&afl=&afcf=';
    case 'paradox': {
      const [host = '', site = ''] = candidate.slug.split('/');
      const query = new URLSearchParams({ compsite_slug: site, limit: '100', page: '1' });
      return 'https://' + host + '/api/job-list-site-ui/search-job?' + query.toString();
    }
    case 'neogov': {
      const [domain = '', agency = ''] = candidate.slug.split('/');
      const query = new URLSearchParams({ agency, sort: 'PositionTitle', isDescendingSort: 'false', page: '1' });
      return 'https://www.' + domain + '/careers/home/index?' + query.toString();
    }
    case 'onlyfy':
      return 'https://' + encodeURIComponent(candidate.slug) + '.onlyfy.jobs/candidate/job/ajax_list?display_length=100&page=1';
    case 'talentclue':
      return 'https://api.talentclue.com/jswidget-ajax/jswidget/jobs/' + encodeURIComponent(candidate.slug) + '/eyJjZGVmIjpmYWxzZSwiY2xvc2VkSm9ic09mVGhlTGFzdE1vbnRocyI6IjEyIiwiY29udHJhY3QiOmZhbHNlLCJjb3VudHJpZXMiOm51bGwsImRlcGFydG1lbnQiOltdLCJpbmNsdWRlT25seUNsb3NlZEpvYnMiOmZhbHNlLCJpbmR1c3RyeSI6W10sImxhbmciOiJlcyIsIm9wIjoxLCJwb3NpdGlvbiI6W10sInByb3ZpbmNlcyI6W10sInNob3dBcmNoaXZlZEpvYnMiOmZhbHNlLCJzdWJzIjoiMSJ9';
    case 'talentstorm':
      return 'https://api.talentstorm.de/api/v1/joboffers/basic/' + encodeURIComponent(candidate.slug) + '?pagination=false';
    case 'viterbit':
      return 'https://' + encodeURIComponent(candidate.slug) + '.viterbit.site/';
    case 'vention':
      return 'https://join.ventionteams.com/api/v2/pages/?type=join_vacancy.VacancyPage&fields=*&limit=20&offset=0';
    case 'compleo':
      return 'https://jobs.compleo.app/sitemap.xml';
    case 'earcu':
      return 'https://' + candidate.slug + '/jobs/rss';
    case 'epam':
      return 'https://' + candidate.slug + '/sitemap.xml.gz';
    case 'wpyoast':
      return 'https://' + candidate.slug + '/sitemap.xml';
    case 'higherme': {
      const query = new URLSearchParams({
        page: '1',
        limit: '100',
        includes: 'location,location.brand',
        'filters[brand.id]': candidate.slug,
      });
      return 'https://api.higherme.com/classic/jobs?' + query.toString();
    }
    case 'velorahr': {
      const query = new URLSearchParams({ filter: '{}', range: '[0,999]', sort: '["id","DESC"]' });
      return 'https://api.velorahr.com/api/public/career-site/' + encodeURIComponent(candidate.slug) + '/offers?' + query.toString();
    }
    case 'friendwork':
      return 'https://api.friend.work/Publication/CareerPortal?' + new URLSearchParams({ token: candidate.slug }).toString();
    case 'hurma':
      return 'https://' + encodeURIComponent(candidate.slug) + '.hurma.work/api/v1/public-vacancies?page=1&per_page=100';
    case 'kenjo':
      return 'https://' + encodeURIComponent(candidate.slug) + '.kenjo.io/api/controller/career-site/public/' + encodeURIComponent(candidate.slug) + '/positions';
    case 'polymer':
      return 'https://api.polymer.co/v1/hire/organizations/' + encodeURIComponent(candidate.slug) + '/jobs?page=1';
    case 'recruitify':
      return 'https://api.recruitify.ai/apply/project?page=1';
    case 'senior':
      return 'https://platform.senior.com.br/t/senior.com.br/bridge/1.0/anonymous/rest/hcm/careersmanagercandidate/queries/searchVacancies';
    case 'werecruit': {
      const [locale = '', tenant = ''] = candidate.slug.split('/');
      return 'https://careers.werecruit.io/' + encodeURIComponent(locale) + '/' + encodeURIComponent(tenant);
    }
    case 'luxoft':
      return 'https://' + candidate.slug + '/jobs?perPage=60';
    case 'loxo':
      return 'https://' + candidate.slug;
    case 'umantis':
      return 'https://' + candidate.slug + '/Jobs/All';
    case 'hcshiring':
      return 'https://' + encodeURIComponent(candidate.slug) + '.hcshiring.com/api/jobs?page=1';
    case 'meincheckin':
      return 'https://www.mein-check-in.de/' + encodeURIComponent(candidate.slug);
    case 'spark':
      return 'https://hub.spark.work/api/jobOpenings?pageNumber=1&pageSize=100';
    case 'erecruiter':
      return 'https://skk.erecruiter.pl/GetHtml.ashx?' + new URLSearchParams({ cfg: candidate.slug, grid: 'rows', pn: '1' }).toString();
    case 'cvwarehouse':
      return 'https://jobpage.cvwarehouse.com/?' + new URLSearchParams({ companyGuid: candidate.slug }).toString();
    case 'idealtraits':
      return 'https://app.idealtraits.com/company/' + btoa(candidate.slug) + '/careers?page=1';
    case 'recrutei':
      return 'https://api.recrutei.com.br/api/v2/vacancies/per-departments/' + encodeURIComponent(candidate.slug);
    case 'potok':
      return 'https://' + encodeURIComponent(candidate.slug) + '.potok.io/open/jobs/';
    case 'epreselec':
      return 'https://' + encodeURIComponent(candidate.slug) + '.epreselec.com/Ofertas/Ofertas.aspx';
    case 'njoyn': {
      const [tenant = '', site = '', clid = ''] = candidate.slug.toLowerCase().split('/');
      const query = new URLSearchParams({ NTKN: 'c', clid, Page: 'joblisting', lang: '1', pn: '1' });
      return 'https://' + tenant + '.njoyn.com/' + site + '/xweb/xweb.asp?' + query.toString();
    }
    case 'brassring': {
      const match = /^([^?]+)\\?partnerid=([0-9]+)&siteid=([0-9]+)$/i.exec(candidate.slug);
      if (!match) return 'https://invalid.brassring.com/';
      return 'https://' + match[1] + '/TGnewUI/Search/Home/Home?' + new URLSearchParams({ partnerid: match[2]!, siteid: match[3]! }).toString();
    }
    case 'trinethire':
      return 'https://app.trinethire.com/companies/' + encodeURIComponent(candidate.slug) + '/jobs';
    case 'hroffice':
      return 'https://' + encodeURIComponent(candidate.slug) + '.inhroffice.com/api/nl/vacancies';
    case 'talenthr':
      return 'https://jobs.talenthr.io/' + encodeURIComponent(candidate.slug);
    case 'careerspage':
      return 'https://' + s + '.careers-page.com/';
    case 'hrmanager':
      return 'https://api.hr-manager.net/jobportal.svc/' + encodeURIComponent(candidate.slug) + '/positionlist/json/?incads=1&take=2000';
    case 'hiringroom':
      return 'https://' + s + '.hiringroom.com/jobs/getVacanciesForPortal/1';
    case 'briefhq':
      return 'https://' + candidate.slug.replace(/\/+$/, '');
    case 'harri':
      return 'https://gateway.harri.com/core/api/v1/profile/slug/' + s;
    case 'livehire':
      return 'https://www.livehire.com/careers-api/talent-job-search';
    case 'hirehive':
      return 'https://' + s + '.hirehive.com/api/v2/jobs?page=1&page_size=100';
    case 'jobspage':
      return 'https://' + s + '.jobspage.co/';
    case 'taleobe': {
      const [org = '', cws = ''] = candidate.slug.split(':');
      const feed = 'https://tbe.taleo.net/ats/servlet/Rss?' + new URLSearchParams({ org, cws }).toString();
      return 'https://tbe.taleo.net/dispatcher/servlet/DispatcherServlet?' + new URLSearchParams({ org, act: 'redirectOrg', redirectUrl: feed }).toString();
    }
    case 'opencats':
      return 'https://' + candidate.slug.replace(/\/+$/, '') + '/index.php?m=careers&p=showAll';
    case 'easycruit':
      return 'https://' + s + '.easycruit.com/export/xml/vacancy/list.xml';
    case 'bullhorn': {
      const [cluster = '', token = ''] = candidate.slug.split(':');
      const query = new URLSearchParams({ query: '(isOpen:1)', fields: 'id,title,publicDescription,address(city,state,countryName),dateAdded,employmentType', sort: '-dateAdded', count: '500', start: '0' });
      return 'https://public-rest' + cluster + '.bullhornstaffing.com/rest-services/' + encodeURIComponent(token) + '/search/JobOrder?' + query.toString();
    }
    case 'darwinbox':
      return 'https://' + candidate.slug + '/ms/candidateapi/job/alljobs';
    case 'dover':
      return 'https://app.dover.com/api/v1/careers-page-slug/' + s;
    case 'enlizt':
      return 'https://' + s + '.enlizt.me/';
    case 'likeit':
      return 'https://' + s + '.likeit.fi/jsp/duuni/AdvertRss.jsp';
    case 'talentlyft':
      return 'https://' + s + '.talentlyft.com/sitemap.xml';
    case 'emply': {
      const host = candidate.slug.includes('.') ? candidate.slug : candidate.slug + '.career.emply.com';
      return 'https://' + host + '/api/integration/vacancy/get-page';
    }
    case 'employmenthero':
      return 'https://services.employmenthero.com/ats/api/v1/career_page/organisations/' + encodeURIComponent(candidate.slug) + '/jobs?page_index=1&item_per_page=50';
    case 'firefish':
      return 'https://' + candidate.slug + '/rss/adverts/latest.aspx';
    case 'appone':
      return 'https://jobs.appone.com/api/portal/v1/companyjobposts/' + s;
    case 'flatchr':
      return 'https://careers.flatchr.io/company/' + s + '.json';
    case 'beehire':
      return 'https://app.beehire.com/users/getPublicCampaigns/' + s;
    case 'jobscore':
      return 'https://careers.jobscore.com/jobs/' + s + '/feed.json?sort=date&limit=1000';
    case 'quickin':
      return 'https://api.quickin.io/public/accounts/' + s;
    case 'homerun':
      return 'https://feed.homerun.co/' + s;
    case 'peopleforce':
      return 'https://' + encodeURIComponent(candidate.slug) + '.peopleforce.io/careers?page=1';
    case 'greenhouse':
      return `https://boards-api.greenhouse.io/v1/boards/${s}/jobs`;
    case 'lever':
      return candidate.slug.startsWith('eu-')
        ? `https://api.eu.lever.co/v0/postings/${encodeURIComponent(candidate.slug.slice(3))}?mode=json&limit=200`
        : `https://api.lever.co/v0/postings/${s}?mode=json&limit=200`;
    case 'cleverstaff':
      return 'https://cleverstaff.net/hr/public/getAllOpenVacancy?alias=' + encodeURIComponent(candidate.slug);
    case 'gr8people':
      return 'https://' + candidate.slug + '/jobs';
    case 'greythr':
      return 'https://' + candidate.slug + '/hire/api/career/published_jobs/';
    case 'ashbygraphql':
      return 'https://jobs.ashbyhq.com/api/non-user-graphql?op=ApiJobBoardWithTeams';
    case 'ashby':
      return `https://api.ashbyhq.com/posting-api/job-board/${s}`;
    case 'pageup':
      return candidate.slug === '1023'
        ? 'https://jobs.northmemorial.com/nmh/en-us/search/?page-items=1000'
        : `https://careers.pageuppeople.com/${s}/cw/en/search/?page-items=1000`;
    case 'traffit':
      return `https://${s}.traffit.com/public/an/list/?limit=100&offset=0`;
    case 'tenstreet':
      return `https://pulse.tenstreet.com/share_app_index.php?company_id=${s}`;
    case 'talentsoft':
      return `https://${s}/offre-de-emploi/liste-toutes-offres.aspx?all=1&mode=list&page=1`;
    case 'freshteam':
      return `https://${s}.freshteam.com/jobs?page=1`;
    case 'applicantstack':
      return `https://${s}.applicantstack.com/x/openings`;
    case 'rexx':
      return 'https://' + candidate.slug + '/stellenangebote.html?all=1&mode=list&start=0';
    case 'helixjobs':
      return `https://helixjobs.com/_/joblist?iid=${s}&page=1`;
    case 'hibob':
      return `https://${s}.careers.hibob.com/api/job-ad`;
    case 'herp':
      return `https://herp.careers/v1/${s}`;
    case 'dvinci':
      return `https://${s}/jobPublication/list.json`;
    case 'digitalrecruiters':
      return `https://api.digitalrecruiters.com/careers/v1/careers-sites/${encodeURIComponent(candidate.slug)}`;
    case 'feishujobs':
      return `https://${s}/api/v1/config/job/filters/2`;
    case 'eightfold': {
      const [host, domain] = candidate.slug.split('/');
      const query = new URLSearchParams({ domain: domain ?? '', query: '', start: '0', num: '10', sort_by: 'relevance' });
      return `https://${host}/api/pcsx/search?${query.toString()}`;
    }
    case 'pyjamahr':
      return 'https://api.pyjamahr.com/api/career/jobs/?company_slug=' + encodeURIComponent(candidate.slug) + '&page=1';
    case 'workablemarketplace':
      return 'https://jobs.workable.com/api/v1/companies/' + s;
    case 'workable':
      return `https://apply.workable.com/api/v1/widget/accounts/${s}`;
    case 'recruitee':
      return `https://${s}.recruitee.com/api/offers/`;
    case 'smartrecruiters':
      return `https://api.smartrecruiters.com/v1/companies/${s}/postings?limit=10`;
    case 'inhire':
      return 'https://api.inhire.app/job-posts/public/pages';
    case 'bizneo':
      return `https://${s}/jobs?page=1`;
    case 'gethired':
      return `https://${s}.easyapply.co/rss`;
    case 'coveto':
      return `https://${s}.coveto.de/public/rss/`;
    case 'recruiterflow':
      return `https://recruiterflow.com/${s}/jobs`;
    case 'breezy':
      return `https://${s}.breezy.hr/json`;
    case 'pinpoint':
      return `https://${s}.pinpointhq.com/postings.json`;
    case 'personio':
      return `https://${s}.jobs.personio.de/xml`;
    case 'bamboohr':
      return `https://${s}.bamboohr.com/careers/list`;
    case 'teamtailor':
      return `https://${s}.teamtailor.com/jobs.rss`;
    case 'workday': {
      const [tenant = '', region = 'wd5', site = ''] = candidate.slug.split('/');
      return 'https://' + tenant + '.' + region + '.myworkdayjobs.com/wday/cxs/' + encodeURIComponent(tenant) + '/' + encodeURIComponent(site) + '/jobs';
    }
    case 'dou':
      return 'https://jobs.dou.ua/companies/' + s + '/vacancies/';
    default:
      return atsBoardEndpoint(candidate.provider as AtsProvider, candidate.slug);
  }
  return extendedBoardApi(candidate);
}

/** Number of jobs the board's API lists; -1 when the board does not answer. */
function recruiterflowJobCount(body: string): number {
  const assignment = /window\.jobsList\s*=\s*/.exec(body);
  if (!assignment) return -1;
  const start = assignment.index + assignment[0].length;
  if (body[start] !== '{') return -1;

  let depth = 0;
  let inString = false;
  let escaped = false;
  let end = -1;
  for (let index = start; index < body.length; index += 1) {
    const character = body[index]!;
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
  if (end < 0) return -1;

  try {
    const payload: unknown = JSON.parse(body.slice(start, end + 1));
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return -1;
    const departments = (payload as Record<string, unknown>).department;
    if (!Array.isArray(departments)) return -1;
    let total = 0;
    for (const group of departments) {
      if (!Array.isArray(group) || !Array.isArray(group[1])) return -1;
      total += group[1].length;
    }
    return total;
  } catch {
    return -1;
  }
}

export function countJobs(provider: DiscoveredProvider, body: string): number {
  if (provider === 'coveto') {
    if (!/<channel(?:\s[^>]*)?>/i.test(body)) return -1;
    return (body.match(/<item(?:\s[^>]*)?>/gi) ?? []).length;
  }
  if (provider === 'recruiterflow') return recruiterflowJobCount(body);
  if (provider === 'helixjobs') {
    if (/Keine Ergebnisse gefunden/i.test(body)) return 0;
    const match = /([0-9][0-9.]*)\s*Treffer/i.exec(body);
    if (!match?.[1]) return -1;
    const count = Number(match[1].replace(/\./g, ''));
    return Number.isFinite(count) ? count : -1;
  }
  if (provider === 'personio') return (body.match(/<position>/g) ?? []).length;
  if (provider === 'teamtailor') return body.includes('<rss') ? (body.match(/<item>/g) ?? []).length : -1;
  if (isExtendedProvider(provider)) return countExtendedJobs(provider, body);
  if (provider === 'applicantstack') {
    const table = /<table\b[^>]*\bid=["']data-table["'][^>]*>/i.exec(body);
    if (!table) return -1;
    const pager = /class=["'][^"']*\btablepager\b[^"']*["'][^>]*>([\s\S]*?)<\/[^>]+>/i.exec(body)?.[1] ?? '';
    const countMatch = /of\s+([0-9,]+)/i.exec(pager);
    if (countMatch?.[1]) return Number(countMatch[1].replace(/,/g, ''));
    const tableHtml = /<table\b[^>]*\bid=["']data-table["'][^>]*>([\s\S]*?)<\/table\s*>/i.exec(body)?.[1] ?? '';
    const rows = (tableHtml.match(/\/x\/detail\/[^"'?#\s]+/gi) ?? []).length;
    return rows === 0 ? 0 : -1;
  }
  if (provider === 'freshteam') {
    const ids = new Set([...body.matchAll(/\/jobs\/([A-Za-z0-9_-]{12})(?:[/?#"' ]|$)/gi)].map((match) => match[1]));
    return ids.size;
  }
  if (provider === 'talentsoft') {
    const total = /<[^>]*id=["'][^"']*_Pagination_TotalOffers["'][^>]*>([\s\S]*?)<\/[^>]+>/i.exec(body)?.[1] ?? '';
    const digits = total.replace(/<[^>]*>/g, ' ').match(/[0-9][0-9\s.,]*/)?.[0]?.replace(/[^0-9]/g, '');
    if (digits) return Number(digits);
    return /_NoResult_NoResult/.test(body) ? 0 : -1;
  }
  if (provider === 'tenstreet') {
    return new Set([...body.matchAll(/active_job_id=([0-9]+)/gi)].map((match) => match[1])).size;
  }
  if (provider === 'gethired') {
    if (!/<rss(?:\s|>)/i.test(body) || !/<channel(?:\s|>)/i.test(body)) return -1;
    return (body.match(/<item(?:\s[^>]*)?>/gi) ?? []).length;
  }
  if (provider === 'bizneo') {
    const total = /Tenemos\s*<span[^>]*>\s*([0-9.,]+)\s*ofertas/i.exec(body)?.[1];
    if (total) return Number(total.replace(/[.,]/g, ''));
    if (/no tenemos vacantes disponibles/i.test(body)) return 0;
    return new Set([...body.matchAll(/\/jobs\/([A-Za-z0-9][A-Za-z0-9_.~%-]*)/gi)].map((match) => match[1])).size;
  }
  if (provider === 'homerun') {
    if (!/<feed(?:\s[^>]*)?>/i.test(body)) return -1;
    return (body.match(/<entry(?:\s[^>]*)?>/gi) ?? []).length;
  }
  if (provider === 'peopleforce') {
    const ids = new Set([...body.matchAll(/\/careers\/v\/([0-9]+)(?:-[^/?#"' ]*)?(?:[/?#"' ]|$)/gi)].map((match) => match[1]));
    if (ids.size > 0) return ids.size;
    return /peopleforce\.io|data-cy=["']vacancy_meta/i.test(body) ? 0 : -1;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return -1;
  }
  if (provider === 'hirebridge' || provider === 'hireclick') {
    if (typeof parsed === 'string') {
      try {
        parsed = JSON.parse(parsed) as unknown;
      } catch {
        return -1;
      }
    }
    if (provider === 'hirebridge') return Array.isArray(parsed) ? parsed.length : -1;
    const root = parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : {};
    return Array.isArray(root.JobList) ? root.JobList.length : -1;
  }
  if (provider === 'oorwin') {
    const root = parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : {};
    const data = root.data && typeof root.data === 'object' && !Array.isArray(root.data)
      ? root.data as Record<string, unknown>
      : {};
    const listing = data.list_details && typeof data.list_details === 'object' && !Array.isArray(data.list_details)
      ? data.list_details as Record<string, unknown>
      : {};
    const total = Number(listing.total);
    return Number.isFinite(total) && total >= 0 ? total : -1;
  }
  if (Array.isArray(parsed)) return provider === 'lever' || provider === 'breezy' || provider === 'dvinci' ? parsed.length : -1;
  const record = (parsed ?? {}) as Record<string, unknown>;
  if (provider === 'pageup') return typeof record.count === 'number' ? record.count : -1;
  if (provider === 'traffit') {
    const count = Number(record.count);
    return Number.isFinite(count) && count >= 0 ? count : -1;
  }
  if (provider === 'eightfold') {
    const dataValue = record.data;
    const data = dataValue && typeof dataValue === 'object' && !Array.isArray(dataValue)
      ? dataValue as Record<string, unknown>
      : {};
    const positions = Array.isArray(data.positions)
      ? data.positions
      : Array.isArray(record.positions)
        ? record.positions
        : undefined;
    const count = Number(data.count ?? record.count);
    if (Number.isFinite(count) && count >= 0) return count;
    return positions ? positions.length : -1;
  }
  const list = (key: string) => (Array.isArray(record[key]) ? (record[key] as unknown[]).length : -1);
  if (provider === 'workday') return list('jobPostings');
  if (provider === 'talentlyft') {
    if (!/<urlset(?:\s|>)/i.test(body)) return -1;
    return new Set([...body.matchAll(/<loc>[^<]*\/jobs\/[^<]*-[A-Za-z0-9]{3,}(?:\?[^<]*)?<\/loc>/gi)].map((match) => match[0])).size;
  }
  if (provider === 'emply') {
    const data = record.data as Record<string, unknown> | undefined;
    const count = Number(data?.count);
    if (Number.isFinite(count) && count >= 0) return count;
    return data && Array.isArray(data.vacancies) ? data.vacancies.length : -1;
  }
  if (provider === 'employmenthero') {
    const data = record.data as Record<string, unknown> | undefined;
    return data && Array.isArray(data.items) ? data.items.length : -1;
  }
  if (provider === 'firefish') {
    if (!/<rss(?:\\s|>)/i.test(body) || !/<channel(?:\\s|>)/i.test(body)) return -1;
    return (body.match(/<item(?:\\s[^>]*)?>/gi) ?? []).length;
  }
  if (provider === 'appone') return list('jobPosts');
  if (provider === 'flatchr') return list('items');
  if (provider === 'beehire') return list('campaigns');
  if (provider === 'inhire') return list('jobsPage');
  if (provider === 'hibob') return list('jobAdDetails');
  if (provider === 'recruitee') return list('offers');
  if (provider === 'bamboohr') return list('result');
  if (provider === 'pinpoint') return list('data');
  if (provider === 'smartrecruiters')
    return typeof record.totalFound === 'number' ? record.totalFound : -1;
  return list('jobs');
}
const DIGITALRECRUITERS_CHECK_LOCALES: Readonly<Record<string, string>> = {
  cs: 'cs_CZ', da: 'da_DK', de_CH: 'de_CH', de: 'de_DE', en: 'en_GB', es: 'es_ES',
  it_CH: 'it_CH', it: 'it_IT', ja: 'ja_JP', ko: 'ko_KR', fr_CA: 'fr_CA', fr_CH: 'fr_CH',
  fr: 'fr_FR', nl: 'nl_BE', nl_NL: 'nl_NL', pl: 'pl_PL', pt: 'pt_PT', pt_BR: 'pt_BR',
  ro: 'ro_RO', sv: 'sv_SE', tr: 'tr_TR', zh_CN: 'zh_CN', zh_HK: 'zh_HK',
};

async function digitalRecruitersBoardJobs(
  board: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<number> {
  const api = 'https://api.digitalrecruiters.com';
  const siteResponse = await fetchImpl(api + '/careers/v1/careers-sites/' + encodeURIComponent(board), {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (siteResponse.status !== 200) return -1;
  let sitePayload: unknown;
  try {
    sitePayload = JSON.parse(await siteResponse.text());
  } catch {
    return -1;
  }
  const siteRoot = sitePayload && typeof sitePayload === 'object' && !Array.isArray(sitePayload)
    ? sitePayload as Record<string, unknown>
    : {};
  const siteValue = siteRoot.data && typeof siteRoot.data === 'object' && !Array.isArray(siteRoot.data)
    ? siteRoot.data as Record<string, unknown>
    : siteRoot;
  const defaultLocaleValue = siteValue.default_locale ?? siteValue.defaultLocale;
  const localeRecord = defaultLocaleValue && typeof defaultLocaleValue === 'object' && !Array.isArray(defaultLocaleValue)
    ? defaultLocaleValue as Record<string, unknown>
    : {};
  const localeCode = String(localeRecord.iso_code ?? localeRecord.isoCode ?? '').trim().replace(/-/g, '_');
  if (
    (siteValue.is_online !== true && siteValue.isOnline !== true) ||
    siteValue.is_internal === true ||
    siteValue.isInternal === true ||
    !localeCode
  ) return -1;
  const locale = DIGITALRECRUITERS_CHECK_LOCALES[localeCode] ??
    DIGITALRECRUITERS_CHECK_LOCALES[localeCode.slice(0, 2)] ??
    localeCode;

  const url = new URL(api + '/public/v1/careers-site/job-ads');
  url.searchParams.set('domainName', board);
  url.searchParams.set('locale', locale);
  url.searchParams.set('limit', '1');
  url.searchParams.set('page', '1');
  const response = await fetchImpl(url.toString(), {
    method: 'POST',
    headers: { accept: 'application/json', 'content-type': 'application/json' },
    body: JSON.stringify({ filters: {} }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (response.status !== 200) return -1;
  try {
    const payload: unknown = JSON.parse(await response.text());
    const root = payload && typeof payload === 'object' && !Array.isArray(payload)
      ? payload as Record<string, unknown>
      : {};
    const listing = root.data && typeof root.data === 'object' && !Array.isArray(root.data)
      ? root.data as Record<string, unknown>
      : root;
    const count = Number(listing.count);
    return Number.isFinite(count) && count >= 0 ? count : -1;
  } catch {
    return -1;
  }
}

function herpListingLinks(
  html: string,
  base: URL,
  board: string,
): { jobs: Set<string>; groups: Map<string, string> } {
  const jobs = new Set<string>();
  const groups = new Map<string, string>();
  const prefix = '/v1/' + board + '/';
  for (const match of html.matchAll(/href\s*=\s*["']([^"']+)["']/gi)) {
    const href = (match[1] ?? '').replace(/&amp;/g, '&');
    try {
      const url = new URL(href, base);
      if (url.protocol !== 'https:' || url.hostname.toLowerCase() !== 'herp.careers') continue;
      url.searchParams.delete('viaCareers');
      if (!url.pathname.startsWith(prefix)) continue;
      const rest = url.pathname.slice(prefix.length);
      const group = /^requisition-groups\/([^/]+)\/?$/.exec(rest);
      if (group?.[1]) {
        groups.set(group[1], url.toString());
        continue;
      }
      if (rest && !rest.includes('/') && rest !== 'top' && rest !== 'apply') jobs.add(rest);
    } catch {
      continue;
    }
  }
  return { jobs, groups };
}

async function herpBoardJobs(
  board: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<number> {
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(board)) return -1;
  const listingUrl = 'https://herp.careers/v1/' + encodeURIComponent(board);
  const base = new URL(listingUrl);
  const readPage = async (url: string): Promise<string | undefined> => {
    const response = await fetchImpl(url, {
      headers: { accept: 'text/html,application/xhtml+xml' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.status !== 200) return undefined;
    try {
      if (new URL(response.url || url).hostname.toLowerCase() !== 'herp.careers') return undefined;
    } catch {
      return undefined;
    }
    return response.text();
  };
  const root = await readPage(listingUrl);
  if (!root) return -1;
  const initial = herpListingLinks(root, base, board);
  const jobs = initial.jobs;
  if (initial.groups.size > 200) return -1;
  for (const groupUrl of initial.groups.values()) {
    const html = await readPage(groupUrl);
    if (!html) return -1;
    const groupLinks = herpListingLinks(html, base, board);
    for (const id of groupLinks.jobs) jobs.add(id);
  }
  return jobs.size;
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

function rexxLinksForCheck(
  html: string,
  base: URL,
  boardPath: string,
): { jobs: Set<string>; groups: Map<string, string> } {
  const jobs = new Set<string>();
  const groups = new Map<string, string>();
  const prefix = boardPath.replace(/\/$/, '') + '/';
  for (const match of html.matchAll(/href\s*=\s*["']([^"']+)["']/gi)) {
    const href = (match[1] ?? '').replace(/&amp;/g, '&');
    try {
      const url = new URL(href, base);
      if (url.protocol !== 'https:' || !rexxPublicHost(url.hostname)) continue;
      const id = /-[a-z]{2,3}-j(\d+)\.html$/i.exec(url.pathname)?.[1];
      if (id) {
        jobs.add(id);
        continue;
      }
      if (url.hostname.toLowerCase() !== base.hostname.toLowerCase()) continue;
      if (!url.pathname.startsWith(prefix)) continue;
      const rest = url.pathname.slice(prefix.length);
      const group = /^requisition-groups\/([^/]+)\/?$/.exec(rest);
      if (group?.[1]) groups.set(group[1], url.toString());
    } catch {
      continue;
    }
  }
  return { jobs, groups };
}

async function rexxBoardJobs(
  board: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<number> {
  if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+(?:\/[A-Za-z0-9._-]+)*$/i.test(board)) {
    return -1;
  }
  const base = new URL('https://' + board + '/');
  const boardPath = base.pathname.replace(/\/$/, '');
  const listUrl = new URL(boardPath + '/stellenangebote.html', base.origin);
  listUrl.searchParams.set('all', '1');
  listUrl.searchParams.set('mode', 'list');
  listUrl.searchParams.set('start', '0');
  const fetchPage = async (url: string): Promise<string | undefined> => {
    const response = await fetchImpl(url, {
      headers: { accept: 'text/html,application/xhtml+xml' },
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.status !== 200) return undefined;
    if (new URL(response.url || url).hostname.toLowerCase() !== base.hostname.toLowerCase()) return undefined;
    return response.text();
  };
  const root = await fetchPage(listUrl.toString());
  if (!root || !/rexx-systems\.com/i.test(root)) return -1;
  const first = rexxLinksForCheck(root, base, boardPath);
  const jobs = first.jobs;
  if (first.groups.size > 200) return -1;
  for (const groupUrl of first.groups.values()) {
    const html = await fetchPage(groupUrl);
    if (!html || !/rexx-systems\.com/i.test(html)) return -1;
    const groupLinks = rexxLinksForCheck(html, base, boardPath);
    for (const id of groupLinks.jobs) jobs.add(id);
  }
  return jobs.size;
}

const FEISHU_DISCOVERY_USER_AGENT = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

async function feishujobsBoardJobs(
  board: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<number> {
  if (
    board !== 'jobs.bytedance.com' &&
    !/^[a-z0-9-]+\.jobs\.feishu\.cn$/i.test(board)
  ) return -1;
  const headers = { accept: 'application/json', 'user-agent': FEISHU_DISCOVERY_USER_AGENT };
  const get = await fetchImpl('https://' + board + '/api/v1/config/job/filters/2', {
    headers,
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (get.status !== 200) return -1;
  let filters: unknown;
  try {
    filters = JSON.parse(await get.text());
  } catch {
    return -1;
  }
  const filterRoot = filters && typeof filters === 'object' && !Array.isArray(filters)
    ? filters as Record<string, unknown>
    : {};
  const data = filterRoot.data && typeof filterRoot.data === 'object' && !Array.isArray(filterRoot.data)
    ? filterRoot.data as Record<string, unknown>
    : {};
  if (Number(filterRoot.code) !== 0 || !Array.isArray(data.job_type_list)) return -1;
  const categories = data.job_type_list.flatMap((raw) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return [];
    const row = raw as Record<string, unknown>;
    return row.en_name === 'R&D' || row.name === '研发' ? [String(row.id ?? '')] : [];
  }).filter(Boolean);
  if (!categories.length) return -1;

  let total = 0;
  for (const hire of ['1', '2']) {
    const response = await fetchImpl('https://' + board + '/api/v1/search/job/posts', {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({
        limit: 1,
        offset: 0,
        job_category_id_list: categories,
        recruitment_id_list: [hire],
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.status !== 200) return -1;
    let payload: unknown;
    try {
      payload = JSON.parse(await response.text());
    } catch {
      return -1;
    }
    const root = payload && typeof payload === 'object' && !Array.isArray(payload)
      ? payload as Record<string, unknown>
      : {};
    const searchData = root.data && typeof root.data === 'object' && !Array.isArray(root.data)
      ? root.data as Record<string, unknown>
      : {};
    const count = Number(searchData.count);
    if (Number(root.code) !== 0 || !Number.isFinite(count) || count < 0 || count >= 10_000) return -1;
    total += count;
  }
  return total;
}

let cvwarehouseProbeTail: Promise<void> = Promise.resolve();
let cvwarehouseProbeNextAt = 0;
function paceCvwarehouseProbe(): Promise<void> {
  const next = cvwarehouseProbeTail.then(async () => {
    const wait = Math.max(0, cvwarehouseProbeNextAt - Date.now());
    if (wait > 0) await new Promise<void>((resolve) => setTimeout(resolve, wait));
    cvwarehouseProbeNextAt = Date.now() + 500;
  });
  cvwarehouseProbeTail = next.catch(() => {});
  return next;
}

let idealtraitsProbeTail: Promise<void> = Promise.resolve();
let idealtraitsProbeNextAt = 0;
function paceIdealtraitsProbe(): Promise<void> {
  const next = idealtraitsProbeTail.then(async () => {
    const wait = Math.max(0, idealtraitsProbeNextAt - Date.now());
    if (wait > 0) await new Promise<void>((resolve) => setTimeout(resolve, wait));
    idealtraitsProbeNextAt = Date.now() + 667;
  });
  idealtraitsProbeTail = next.catch(() => {});
  return next;
}

let loxoProbeTail: Promise<void> = Promise.resolve();
let loxoProbeNextAt = 0;
function paceLoxoProbe(): Promise<void> {
  const next = loxoProbeTail.then(async () => {
    const wait = Math.max(0, loxoProbeNextAt - Date.now());
    if (wait > 0) await new Promise<void>((resolve) => setTimeout(resolve, wait));
    loxoProbeNextAt = Date.now() + 350;
  });
  loxoProbeTail = next.catch(() => {});
  return next;
}

let recruitifyProbeTail: Promise<void> = Promise.resolve();
let recruitifyProbeNextAt = 0;
function paceRecruitifyProbe(): Promise<void> {
  const next = recruitifyProbeTail.then(async () => {
    const wait = Math.max(0, recruitifyProbeNextAt - Date.now());
    if (wait > 0) await new Promise<void>((resolve) => setTimeout(resolve, wait));
    recruitifyProbeNextAt = Date.now() + 500;
  });
  recruitifyProbeTail = next.catch(() => {});
  return next;
}

let friendworkProbeTail: Promise<void> = Promise.resolve();
async function withFriendworkProbe<T>(request: () => Promise<T>): Promise<T> {
  const previous = friendworkProbeTail;
  let release: () => void = () => {};
  friendworkProbeTail = new Promise<void>((resolve) => { release = resolve; });
  await previous;
  try {
    return await request();
  } finally {
    release();
  }
}

let highermeProbeTail: Promise<void> = Promise.resolve();
let highermeProbeNextAt = 0;
function paceHighermeProbe(): Promise<void> {
  const next = highermeProbeTail.then(async () => {
    const wait = Math.max(0, highermeProbeNextAt - Date.now());
    if (wait > 0) await new Promise<void>((resolve) => setTimeout(resolve, wait));
    highermeProbeNextAt = Date.now() + 30_000;
  });
  highermeProbeTail = next.catch(() => {});
  return next;
}

let velorahrProbeTail: Promise<void> = Promise.resolve();
let velorahrProbeNextAt = 0;
function paceVelorahrProbe(): Promise<void> {
  const next = velorahrProbeTail.then(async () => {
    const wait = Math.max(0, velorahrProbeNextAt - Date.now());
    if (wait > 0) await new Promise<void>((resolve) => setTimeout(resolve, wait));
    velorahrProbeNextAt = Date.now() + 1_000;
  });
  velorahrProbeTail = next.catch(() => {});
  return next;
}

let njoynProbeTail: Promise<void> = Promise.resolve();
let njoynProbeNextAt = 0;
function paceNjoynProbe(): Promise<void> {
  const next = njoynProbeTail.then(async () => {
    const wait = Math.max(0, njoynProbeNextAt - Date.now());
    if (wait > 0) await new Promise<void>((resolve) => setTimeout(resolve, wait));
    njoynProbeNextAt = Date.now() + 5_000;
  });
  njoynProbeTail = next.catch(() => {});
  return next;
}

export async function boardJobs(
  candidate: BoardCandidate,
  rawFetch: typeof fetch,
  timeoutMs = 12_000,
): Promise<number> {
  // Хост доски задаёт чужая страница: все запросы ниже идут через общую проверку.
  const fetchImpl = guardFetch(rawFetch);
  if (ATS_PROVIDERS.some((contract) => contract.provider === candidate.provider && contract.crawlPermission !== 'allowed')) {
    return -1;
  }
  if (isExtendedProvider(candidate.provider)) {
    if (!validBoardSlug(candidate)) return -1;
    return boardJobsExtended(candidate, fetchImpl, timeoutMs);
  }
  if (candidate.provider === 'vouch') {
    if (!/^[a-z0-9][a-z0-9-]{0,127}$/i.test(candidate.slug)) return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'text/html,application/xhtml+xml' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const flight = nextFlightText(await response.text());
      return flight ? flightArrayCount(flight, '"listings":', '[') : -1;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'peoplesoft') {
    const parts = candidate.slug.split('/');
    if (parts.length !== 4 || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(parts[0] ?? '')) return -1;
    try {
      const client = createFeedClient({ timeoutMs, fetchImpl: publicFetch });
      const html = await client.getText(boardApi(candidate), { session: true });
      if (!/<form\b(?=[^>]*\bname=["']win0["'])/i.test(html)) return -1;
      const countHtml = /id=["']win0divHRS_AGNT_RSLT_Irowcnt\$0["'][^>]*>([\s\S]*?)<\//i.exec(html)?.[1] ?? '';
      const countText = countHtml.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/(\d)[\s.,](\d{3})\b/g, '$1$2');
      const of = /\bof\s+(\d+)/i.exec(countText)?.[1];
      const numbers = countText.match(/\d+/g) ?? [];
      const total = of ? Number(of) : numbers.length ? Number(numbers[numbers.length - 1]) : Number.NaN;
      return Number.isSafeInteger(total) && total >= 0 ? total : -1;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'inploi') {
    if (!/^[a-z0-9][a-z0-9-]{0,127}$/i.test(candidate.slug)) return -1;
    try {
      let pageResponse = await fetchImpl(`https://www.inploi.com/company/${encodeURIComponent(candidate.slug)}/search`, {
        headers: { accept: 'text/html,application/xhtml+xml' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (pageResponse.status !== 200) return -1;
      let html = await pageResponse.text();
      const host = new URL(pageResponse.url || `https://www.inploi.com/company/${encodeURIComponent(candidate.slug)}/search`).hostname;
      let credentials = inploiCredentials(html);
      if (!credentials) {
        pageResponse = await fetchImpl(`https://${host}/search`, {
          headers: { accept: 'text/html,application/xhtml+xml' },
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (pageResponse.status !== 200) return -1;
        html = await pageResponse.text();
        const final = new URL(pageResponse.url || `https://${host}/search`);
        if (final.protocol !== 'https:' || final.hostname !== host) return -1;
        credentials = inploiCredentials(html);
      }
      if (!credentials) return -1;
      const query = new URLSearchParams({ 'filters[segment_ids][0]': credentials.segment, query: '', page: '1', per_page: '1' });
      const response = await fetchImpl(`https://api.inploi.com/search/results?${query}`, {
        headers: { accept: 'application/json', 'x-publishable-key': credentials.key },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const payload = JSON.parse(await response.text()) as Record<string, unknown>;
      const pagination = payload.pagination && typeof payload.pagination === 'object'
        ? payload.pagination as Record<string, unknown>
        : {};
      const total = Number(pagination.total);
      return Number.isSafeInteger(total) && total >= 0 ? total : -1;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'prospective') {
    if (!/^[1-9][0-9]{0,9}$/.test(candidate.slug)) return -1;
    try {
      const query = new URLSearchParams({ lang: 'de', limit: '1', offset: '0' });
      const response = await fetchImpl(`https://ohws.prospective.ch/public/v1/medium/${candidate.slug}/jobs?${query}`, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const payload = JSON.parse(await response.text()) as Record<string, unknown>;
      const total = Number(payload.total);
      return Number.isSafeInteger(total) && total >= 0 && Array.isArray(payload.jobs) ? total : -1;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'intervieweb') {
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(candidate.slug)) return -1;
    const origin = `https://${candidate.slug.toLowerCase()}`;
    try {
      const firstResponse = await fetchImpl(`${origin}/en/career`, {
        headers: { accept: 'text/html,application/xhtml+xml' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (firstResponse.status !== 200) return -1;
      const firstHtml = await firstResponse.text();
      const pages = Number(/Page\s+\d+\s+of\s+(\d+)/i.exec(firstHtml.replace(/<[^>]*>/g, ' '))?.[1] ?? 1);
      if (!Number.isSafeInteger(pages) || pages < 1 || pages > 200) return -1;
      const idPattern = /\/jobs\/[^/?#]*-(\d+)\//i;
      const ids = new Set([...firstHtml.matchAll(/href=["']([^"']+)["']/gi)].map((match) => idPattern.exec(match[1] ?? '')?.[1]).filter(Boolean) as string[]);
      if (pages === 1) return ids.size > 0 || /no\s+(?:open\s+)?(?:jobs|vacancies|positions)/i.test(firstHtml) ? ids.size : -1;
      const endpointRaw = /<input\b(?=[^>]*\bid=["']url-for-announces["'])(?=[^>]*\bvalue=["']([^"']+)["'])[^>]*>/i.exec(firstHtml)?.[1]?.replace(/&amp;/gi, '&');
      const section = /'section'\s*:\s*'([^']+)'/.exec(firstHtml)?.[1];
      if (!endpointRaw || !section) return -1;
      const endpoint = new URL(endpointRaw, origin);
      if (endpoint.protocol !== 'https:' || endpoint.hostname.toLowerCase() !== new URL(origin).hostname.toLowerCase()) return -1;
      for (let page = 2; page <= pages; page += 1) {
        await new Promise<void>((resolve) => setTimeout(resolve, 700));
        const form = new URLSearchParams({ act1: 'vacancyListCareer', section, order: 'date', page: String(page) });
        const response = await fetchImpl(endpoint.toString(), {
          method: 'POST',
          headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' },
          body: form.toString(),
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (response.status !== 200) return -1;
        const data = (JSON.parse(await response.text()) as Record<string, unknown>).data;
        if (typeof data !== 'string') return -1;
        for (const match of data.matchAll(/href=["']([^"']+)["']/gi)) {
          const id = idPattern.exec(match[1] ?? '')?.[1];
          if (id) ids.add(id);
        }
      }
      return ids.size;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'hrsmart') {
    if (!/^[a-z0-9][a-z0-9.-]*\.hrdepartment\.com$/i.test(candidate.slug)) return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'text/html,application/xhtml+xml' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const body = await response.text();
      if (!/id=["']jobSearchResultsGrid_table["']/i.test(body)) return -1;
      const total = /Displaying\s+[0-9,]+\s*-\s*[0-9,]+\s+of\s+([0-9,]+)/i.exec(body)?.[1];
      return total ? Number(total.replace(/,/g, '')) : -1;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'northstone') {
    const [host = '', section = ''] = candidate.slug.split('/');
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(host) || !/^[a-z0-9-]+$/i.test(section)) return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'text/html,application/xhtml+xml' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const body = await response.text();
      const pattern = new RegExp(`href=["'][^"']*\\/${section}\\/[^/?#"']+\\/?(?:[?#][^"']*)?["']`, 'gi');
      return new Set([...body.matchAll(pattern)].map((match) => match[0])).size;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'rapyd') {
    if (!/^www\.rapyd\.net$/i.test(candidate.slug)) return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'text/html,application/xhtml+xml' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const body = await response.text();
      const ids = new Set([...body.matchAll(/\/company\/careers\/positions\/([^/?#"']+)/gi)].map((match) => match[1]));
      return ids.size > 0 || /careers-search/i.test(body) ? ids.size : -1;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'selfrecruit') {
    if (!/^[a-z0-9][a-z0-9-]*$/i.test(candidate.slug)) return -1;
    try {
      const base = `https://${candidate.slug.toLowerCase()}.selfrecruit.ge`;
      const ids = new Set<string>();
      for (let page = 0; page < 100; page += 1) {
        if (page > 0) await new Promise<void>((resolve) => setTimeout(resolve, 700));
        const response = await fetchImpl(`${base}/vacancies/${page * 10}`, {
          headers: { accept: 'text/html,application/xhtml+xml' },
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (response.status !== 200) return -1;
        const body = await response.text();
        const before = ids.size;
        for (const match of body.matchAll(/href=["'](?:https?:\/\/[^/"']+)?\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:[/?#"']|$)/gi)) {
          if (match[1]) ids.add(match[1].toLowerCase());
        }
        if (page === 0 && ids.size === 0 && !/vacanc|career/i.test(body)) return -1;
        if (ids.size === before) return ids.size;
        if (page === 99) return -1;
      }
    } catch {
      return -1;
    }
    return -1;
  }
  if (candidate.provider === 'ismartrecruit') {
    if (!/^[a-z0-9.-]+_[a-z0-9._-]+$/i.test(candidate.slug)) return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'text/html,application/xhtml+xml' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const body = await response.text();
      const ids = new Set([...body.matchAll(/[?&]x=(E7p[^&"'\s]*Q9e)/gi)].map((match) => match[1]));
      if (ids.size > 0) return ids.size;
      return /openJobWebsite/i.test(body) ? 0 : -1;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'huntflow') {
    if (!/^[a-z0-9][a-z0-9-]*$/i.test(candidate.slug)) return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const raw = JSON.parse(await response.text()) as unknown;
      const payload = unflattenNuxtPayload(raw, 'huntflow');
      const root = payload && typeof payload === 'object' && !Array.isArray(payload)
        ? payload as Record<string, unknown>
        : {};
      const data = root.data && typeof root.data === 'object' && !Array.isArray(root.data)
        ? root.data as Record<string, unknown>
        : {};
      const vacancies = data.vacancies && typeof data.vacancies === 'object' && !Array.isArray(data.vacancies)
        ? data.vacancies as Record<string, unknown>
        : {};
      return Array.isArray(vacancies.items) ? vacancies.items.filter((item) => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
        const archived = (item as Record<string, unknown>).archived_at;
        return archived === null || archived === undefined || !String(archived).trim();
      }).length : -1;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'humanbit') {
    if (!/^[a-z0-9][a-z0-9-]*$/i.test(candidate.slug)) return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'text/html,application/xhtml+xml' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const flight = nextFlightText(await response.text());
      return flight ? flightArrayCount(flight, '"jobs":', '[') : -1;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'scalis') {
    if (!/^[a-z0-9][a-z0-9-]*$/i.test(candidate.slug)) return -1;
    let total = 0;
    try {
      for (let page = 1; page <= 500; page += 1) {
        if (page > 1) await new Promise<void>((resolve) => setTimeout(resolve, 700));
        const url = `https://${candidate.slug.toLowerCase()}.scalis.ai/jobs?page=${page}&limit=10&sortBy=SORT_BEST_MATCH`;
        const response = await fetchImpl(url, {
          headers: { accept: 'text/html,application/xhtml+xml' },
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (response.status !== 200) return -1;
        const flight = nextFlightText(await response.text());
        if (!flight) return -1;
        const count = flightArrayCount(flight, '"initialData":{"results"', '{');
        if (count < 0) return -1;
        if (count === 0) return total;
        total += count;
        if (page === 500) return -1;
      }
    } catch {
      return -1;
    }
    return -1;
  }
  if (candidate.provider === 'deel') {
    if (!/^[a-z0-9][a-z0-9-]*$/i.test(candidate.slug)) return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'text/html,application/xhtml+xml' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const html = await response.text();
      const chunks = [...html.matchAll(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g)];
      if (chunks.length === 0) return -1;
      let flight = '';
      for (const match of chunks) {
        try {
          flight += JSON.parse(match[1] ?? '') as string;
        } catch {
          return -1;
        }
      }
      const keyAt = flight.indexOf('"jobPostings":');
      const start = keyAt < 0 ? -1 : flight.indexOf('[', keyAt);
      if (start < 0) return -1;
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
        else if (char === '[') depth += 1;
        else if (char === ']' && --depth === 0) {
          const rows = JSON.parse(flight.slice(start, index + 1)) as unknown;
          return Array.isArray(rows) ? rows.length : -1;
        }
      }
      return -1;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'hirebridge') {
    if (!/^[0-9]+$/.test(candidate.slug)) return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      return countJobs(candidate.provider, await response.text());
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'hireclick') {
    if (!/^[a-z0-9][a-z0-9-]*$/i.test(candidate.slug)) return -1;
    try {
      const origin = `https://${candidate.slug.toLowerCase()}.hireclick.com`;
      const page = await fetchImpl(origin + '/jobboard/jobboard.aspx', {
        headers: { accept: 'text/html,application/xhtml+xml' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (page.status !== 200) return -1;
      const html = await page.text();
      const input = /<input\b(?=[^>]*\bid=["']hdnOrgGuid["'])(?=[^>]*\bvalue=["']([^"']+)["'])[^>]*>/i.exec(html);
      const guid = input?.[1]?.trim();
      if (!guid) return -1;
      await new Promise<void>((resolve) => setTimeout(resolve, 10_000));
      const listUrl = new URL('/api/Controllers/JobBoard/GetSettingsAndJobs', origin);
      listUrl.searchParams.set('orgGUID', guid);
      const response = await fetchImpl(listUrl, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      return countJobs(candidate.provider, await response.text());
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'oorwin') {
    if (!/^[a-z0-9][a-z0-9-]*$/i.test(candidate.slug)) return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        method: 'POST',
        headers: { accept: 'application/json', 'content-type': 'application/json' },
        body: JSON.stringify({ sub_domain: candidate.slug.toLowerCase(), limit: 1, page: 1, list_type: 1, order: 'cp_published_on', sort: 'desc' }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const payload = JSON.parse(await response.text()) as Record<string, unknown>;
      if (Number(payload.success) !== 1) return -1;
      return countJobs(candidate.provider, JSON.stringify(payload));
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'cleverstaff') {
    if (!/^[a-z0-9][a-z0-9-]*$/i.test(candidate.slug)) return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const payload = JSON.parse(await response.text()) as Record<string, unknown>;
      return payload.status === 'ok' && Array.isArray(payload.objects) ? payload.objects.length : -1;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'gr8people') {
    if (!/^(?:[a-z0-9-]+\.)?(?:gr8people\.com|workgr8\.com)$/i.test(candidate.slug)) return -1;
    const query = 'query searchJobs($query: String, $start: Int, $first: Int, $after: String, $filters: JobPostingSearchFiltersInput) { searchJobs: searchJobPostings(query: $query, start: $start, first: $first, after: $after, filters: $filters) { results { nodes { key } pageInfo { hasNextPage endCursor } totalCount } } }';
    try {
      const page = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'text/html,application/xhtml+xml' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (page.status !== 200) return -1;
      const html = await page.text();
      const token = /"token"\s*:\s*"(eyJ[^"]+)"/i.exec(html)?.[1];
      if (!token) return -1;
      const response = await fetchImpl('https://' + candidate.slug + '/graphql', {
        method: 'POST',
        headers: { accept: 'application/json', 'content-type': 'application/json', authorization: 'Bearer ' + token },
        body: JSON.stringify({
          operationName: 'searchJobs',
          query,
          variables: { query: '', start: 0, first: 50, filters: {} },
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const payload = JSON.parse(await response.text()) as Record<string, unknown>;
      const data = payload.data as Record<string, unknown> | undefined;
      const search = data?.searchJobs as Record<string, unknown> | undefined;
      const results = search?.results as Record<string, unknown> | undefined;
      const total = Number(results?.totalCount);
      return Number.isFinite(total) && total >= 0 ? total : -1;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'greythr') {
    if (!/^[a-z0-9][a-z0-9-]*\.greythr\.com$/i.test(candidate.slug)) return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        method: 'POST',
        headers: { accept: 'application/json', 'content-type': 'application/json' },
        body: JSON.stringify({}),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const payload = JSON.parse(await response.text()) as Record<string, unknown>;
      return Array.isArray(payload.data) ? payload.data.length : -1;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'ashbygraphql') {
    if (!/^[a-z0-9][a-z0-9._-]*$/i.test(candidate.slug)) return -1;
    const query = 'query ApiJobBoardWithTeams($organizationHostedJobsPageName: String!) { jobBoard: jobBoardWithTeams(organizationHostedJobsPageName: $organizationHostedJobsPageName) { jobPostings { id title locationName employmentType } } }';
    try {
      const response = await fetchImpl(boardApi(candidate), {
        method: 'POST',
        headers: { accept: 'application/json', 'content-type': 'application/json' },
        body: JSON.stringify({
          operationName: 'ApiJobBoardWithTeams',
          variables: { organizationHostedJobsPageName: candidate.slug },
          query,
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const payload = JSON.parse(await response.text()) as Record<string, unknown>;
      if (Array.isArray(payload.errors) && payload.errors.length > 0) return -1;
      const data = payload.data as Record<string, unknown> | undefined;
      const jobBoard = data?.jobBoard as Record<string, unknown> | undefined;
      return Array.isArray(jobBoard?.jobPostings) ? jobBoard!.jobPostings.length : -1;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'quickin') {
    if (!/^[a-z0-9][a-z0-9_-]*$/i.test(candidate.slug)) return -1;
    try {
      const accountResponse = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (accountResponse.status !== 200) return -1;
      const account = JSON.parse(await accountResponse.text()) as Record<string, unknown>;
      const accountId = typeof account._id === 'string' ? account._id : '';
      if (!accountId) return -1;
      const jobsUrl = 'https://api.quickin.io/public/' + encodeURIComponent(accountId) + '/jobs?page=1&limit=100';
      const jobsResponse = await fetchImpl(jobsUrl, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (jobsResponse.status !== 200) return -1;
      const jobs = JSON.parse(await jobsResponse.text()) as Record<string, unknown>;
      return Array.isArray(jobs.docs) ? jobs.docs.length : -1;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'workablemarketplace') {
    if (!/^[A-Za-z0-9]+$/.test(candidate.slug)) return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const payload = JSON.parse(await response.text()) as Record<string, unknown>;
      return Array.isArray(payload.jobs) ? payload.jobs.length : -1;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'paradox') {
    const [host = '', site = ''] = candidate.slug.toLowerCase().split('/');
    if (!/^[a-z0-9.-]+\.paradox\.ai$/.test(host) || !/^[a-z0-9_.-]+$/.test(site)) return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const body = JSON.parse(await response.text()) as Record<string, unknown>;
      const total = Number(body.total_jobs);
      return body.success === true && Number.isFinite(total) && total >= 0 ? total : -1;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'neogov') {
    const [domain = '', agency = ''] = candidate.slug.split('/');
    if (!/^(?:governmentjobs\.com|schooljobs\.com)$/i.test(domain) || !/^[a-z0-9][a-z0-9-]*$/i.test(agency)) return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'text/html,application/xhtml+xml', 'X-Requested-With': 'XMLHttpRequest' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const body = await response.text();
      const rawCount = /<[^>]*\bid=["']job-postings-number["'][^>]*>([\s\S]*?)<\/[^>]+>/i.exec(body)?.[1] ?? '';
      const digits = rawCount.replace(/<[^>]*>/g, '').match(/[0-9][0-9,]*/)?.[0];
      if (digits) return Number(digits.replace(/,/g, ''));
      const ids = new Set([...body.matchAll(/data-job-id=["']([0-9]+)["']/gi)].map((match) => match[1]));
      if (ids.size > 0) return ids.size;
      return /no current openings|no jobs found/i.test(body) ? 0 : -1;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'onlyfy') {
    if (!/^[a-z0-9][a-z0-9-]*$/i.test(candidate.slug)) return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'text/html,application/xhtml+xml' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const body = await response.text();
      return new Set([...body.matchAll(/\/job\/([a-z0-9]+)(?:[/?#"' ]|$)/gi)].map((match) => match[1])).size;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'talentstorm') {
    if (!/^[a-z0-9][a-z0-9-]*$/i.test(candidate.slug)) return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'application/json', origin: 'https://' + candidate.slug + '.talentstorm.de' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const offers = JSON.parse(await response.text()) as unknown;
      return Array.isArray(offers)
        ? offers.filter((offer) => {
            const item = offer as Record<string, unknown>;
            return item.IsPublished === true && Number(item.IDJobtype) !== 6;
          }).length
        : -1;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'viterbit') {
    if (!/^[a-z0-9][a-z0-9-]*$/i.test(candidate.slug)) return -1;
    const url = boardApi(candidate);
    const headers = { accept: 'text/html,application/xhtml+xml' };
    try {
      const response = await fetchImpl(url, {
        headers,
        signal: AbortSignal.timeout(timeoutMs),
      });
      let body = '';
      if (response.status === 200) body = await response.text();
      else if (response.status === 403 || response.status === 202) {
        const fallback = await fetchWithStealthFallback(url, { headers });
        if (fallback.status < 200 || fallback.status >= 300) return -1;
        body = fallback.body;
      } else return -1;
      const ids = new Set([...body.matchAll(/href=["'][^"']*\/[a-z0-9-]+-([a-z0-9]{12})\/?["']/gi)].map((match) => match[1]));
      return ids.size;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'earcu') {
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(candidate.slug)) return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'application/rss+xml, application/xml, text/xml' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const body = await response.text();
      return /<rss(?:\s[^>]*)?>/i.test(body) && /<channel(?:\s[^>]*)?>/i.test(body)
        ? (body.match(/<item(?:\s[^>]*)?>/gi) ?? []).length
        : -1;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'compleo') {
    if (!/^[a-z0-9][a-z0-9-]*$/i.test(candidate.slug)) return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'application/xml, text/xml' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const body = await response.text();
      if (!/<urlset(?:\s|>)/i.test(body)) return -1;
      const ids = new Set<string>();
      const prefix = '/' + candidate.slug.toLowerCase() + '/jobdetail/';
      for (const match of body.matchAll(/<loc(?:\s[^>]*)?>([\s\S]*?)<\/loc\s*>/gi)) {
        const raw = (match[1] ?? '').replace(/&amp;/gi, '&').trim();
        try {
          const url = new URL(raw);
          if (url.protocol !== 'https:' || url.hostname.toLowerCase() !== 'jobs.compleo.app') continue;
          if (!url.pathname.toLowerCase().startsWith(prefix)) continue;
          const id = /^\/[a-z0-9][a-z0-9-]*\/jobdetail\/([a-z0-9]+)\/?$/i.exec(url.pathname)?.[1];
          if (id) ids.add(id);
        } catch {
          continue;
        }
      }
      return ids.size;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'epam') {
    if (candidate.slug.toLowerCase() !== 'careers.epam.com') return -1;
    try {
      const rootUrl = boardApi(candidate);
      const rootResponse = await fetchImpl(rootUrl, {
        headers: { accept: 'application/xml, text/xml' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (rootResponse.status !== 200) return -1;
      const root = await rootResponse.text();
      if (!/<urlset(?:\s|>)|<sitemapindex(?:\s|>)/i.test(root)) return -1;
      const documents = [root];
      if (/<sitemapindex(?:\s|>)/i.test(root)) {
        const locs = [...root.matchAll(/<loc(?:\s[^>]*)?>([\s\S]*?)<\/loc\s*>/gi)]
          .map((match) => (match[1] ?? '').replace(/&amp;/gi, '&').trim())
          .filter(Boolean)
          .slice(0, 40);
        for (const raw of locs) {
          try {
            const url = new URL(raw, rootUrl);
            if (url.protocol !== 'https:' || url.hostname.toLowerCase() !== candidate.slug.toLowerCase()) continue;
            const response = await fetchImpl(url.toString(), {
              headers: { accept: 'application/xml, text/xml' },
              signal: AbortSignal.timeout(timeoutMs),
            });
            if (response.status !== 200) return -1;
            const document = await response.text();
            if (!/<urlset(?:\s|>)/i.test(document)) return -1;
            documents.push(document);
          } catch {
            return -1;
          }
        }
      }
      const ids = new Set<string>();
      for (const document of documents) {
        for (const match of document.matchAll(/<loc(?:\s[^>]*)?>([\s\S]*?)<\/loc\s*>/gi)) {
          const raw = (match[1] ?? '').replace(/&amp;/gi, '&').trim();
          try {
            const url = new URL(raw);
            const id = /\/en\/vacancy\/[^/?#]*-(blt[a-z0-9]+)_en(?:[/?#]|$)/i.exec(url.pathname)?.[1];
            if (url.protocol === 'https:' && url.hostname.toLowerCase() === candidate.slug.toLowerCase() && id) ids.add(id);
          } catch {
            continue;
          }
        }
      }
      return ids.size;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'wpyoast') {
    if (!/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/i.test(candidate.slug)) return -1;
    try {
      const rootUrl = boardApi(candidate);
      const rootResponse = await fetchImpl(rootUrl, {
        headers: { accept: 'application/xml, text/xml' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (rootResponse.status !== 200) return -1;
      const root = await rootResponse.text();
      if (!/<urlset(?:\s|>)|<sitemapindex(?:\s|>)/i.test(root)) return -1;
      const documents: string[] = [];
      if (/<urlset(?:\s|>)/i.test(root)) documents.push(root);
      else {
        const locs = [...root.matchAll(/<loc(?:\s[^>]*)?>([\s\S]*?)<\/loc\s*>/gi)]
          .map((match) => (match[1] ?? '').replace(/&amp;/gi, '&').trim())
          .filter((raw) => /job[_-]?listing/i.test(raw))
          .slice(0, 30);
        for (const raw of locs) {
          try {
            const url = new URL(raw, rootUrl);
            if (url.protocol !== 'https:' || url.hostname.toLowerCase() !== candidate.slug.toLowerCase()) continue;
            const response = await fetchImpl(url.toString(), {
              headers: { accept: 'application/xml, text/xml' },
              signal: AbortSignal.timeout(timeoutMs),
            });
            if (response.status !== 200) return -1;
            const document = await response.text();
            if (!/<urlset(?:\s|>)/i.test(document)) return -1;
            documents.push(document);
          } catch {
            return -1;
          }
        }
        if (locs.length === 0) return 0;
      }
      const ids = new Set<string>();
      for (const document of documents) {
        for (const match of document.matchAll(/<loc(?:\s[^>]*)?>([\s\S]*?)<\/loc\s*>/gi)) {
          const raw = (match[1] ?? '').replace(/&amp;/gi, '&').trim();
          try {
            const url = new URL(raw);
            const id = /\/job\/(\d+)-/i.exec(url.pathname)?.[1];
            if (url.protocol === 'https:' && url.hostname.toLowerCase() === candidate.slug.toLowerCase() && id) ids.add(id);
          } catch {
            continue;
          }
        }
      }
      return ids.size;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'hroffice') {
    if (!/^[a-z0-9][a-z0-9-]*$/i.test(candidate.slug)) return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const payload = JSON.parse(await response.text()) as unknown;
      if (!Array.isArray(payload)) return -1;
      const ids = new Set<string>();
      for (const raw of payload) {
        const row = raw as Record<string, unknown>;
        const id = String(row.id ?? row.ID ?? '');
        if (/^[1-9][0-9]*$/.test(id)) ids.add(id);
      }
      return ids.size;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'higherme') {
    if (!/^[a-f0-9]{13}$/i.test(candidate.slug)) return -1;
    try {
      await paceHighermeProbe();
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const payload = JSON.parse(await response.text()) as Record<string, unknown>;
      const meta = payload.meta as Record<string, unknown> | undefined;
      const total = Number(meta?.total);
      if (!Array.isArray(payload.data) || !Number.isInteger(total) || total < 0) return -1;
      for (const raw of payload.data) {
        const posting = raw as Record<string, unknown>;
        const relations = posting.relations as Record<string, unknown> | undefined;
        const location = relations?.location as Record<string, unknown> | undefined;
        const locationRelations = location?.relations as Record<string, unknown> | undefined;
        const brand = locationRelations?.brand as Record<string, unknown> | undefined;
        if (brand?.id !== undefined && String(brand.id) !== candidate.slug) return -1;
      }
      if (total > 0) return total;
      await paceHighermeProbe();
      const brandResponse = await fetchImpl('https://api.higherme.com/classic/brands/' + encodeURIComponent(candidate.slug), {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      return brandResponse.status === 200 ? 0 : -1;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'velorahr') {
    if (!/^[1-9][0-9]{0,8}$/.test(candidate.slug)) return -1;
    try {
      await paceVelorahrProbe();
      const siteResponse = await fetchImpl('https://api.velorahr.com/api/public/career-site/' + candidate.slug, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (siteResponse.status !== 200) return -1;
      const site = JSON.parse(await siteResponse.text()) as Record<string, unknown>;
      if (!site.data || typeof site.data !== 'object') return -1;
      await paceVelorahrProbe();
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const payload = JSON.parse(await response.text()) as Record<string, unknown>;
      if (!Array.isArray(payload.data) || payload.data.length >= 1000) return -1;
      const ids = new Set<string>();
      for (const raw of payload.data) {
        const offer = raw as Record<string, unknown>;
        const rawId = offer.id;
        const id = typeof rawId === 'number' ? String(rawId) : String(rawId ?? '');
        const siteId = offer.career_site_id;
        const link = String(offer.offer_url ?? '');
        let validLink = false;
        try {
          const url = new URL(link);
          validLink = url.protocol === 'https:' && url.hostname.toLowerCase().endsWith('.career.velorahr.com');
        } catch {
          validLink = false;
        }
        if (/^[1-9][0-9]*$/.test(id) && validLink &&
            (siteId === null || siteId === undefined || String(siteId) === candidate.slug)) ids.add(id);
      }
      return ids.size;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'friendwork') {
    if (!/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(candidate.slug)) return -1;
    try {
      const response = await withFriendworkProbe(() => fetchImpl(boardApi(candidate), {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      }));
      if (response.status !== 200) return -1;
      const payload = JSON.parse(await response.text()) as Record<string, unknown>;
      if (!Array.isArray(payload.publications)) return -1;
      const ids = new Set<string>();
      for (const raw of payload.publications) {
        const posting = raw as Record<string, unknown>;
        const id = String(posting.publishedJobId ?? '');
        if (/^[1-9][0-9]*$/.test(id) && typeof posting.title === 'string' && posting.title.trim()) ids.add(id);
      }
      return ids.size;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'hurma') {
    if (!/^[a-z0-9][a-z0-9-]*$/i.test(candidate.slug)) return -1;
    const target = boardApi(candidate);
    let lastPage: number | undefined;
    const ids = new Set<string>();
    for (let page = 1; page <= 50; page++) {
      const url = new URL(target);
      url.searchParams.set('page', String(page));
      try {
        const response = await fetchImpl(url.toString(), {
          headers: { accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (response.status !== 200) return -1;
        const payload = JSON.parse(await response.text()) as Record<string, unknown>;
        const meta = payload.meta as Record<string, unknown> | undefined;
        const data = payload.data;
        const current = Number(meta?.current_page);
        const totalPages = Number(meta?.last_page);
        if (!Array.isArray(data) || current !== page || !Number.isInteger(totalPages) || totalPages < 1) return -1;
        if (lastPage !== undefined && lastPage !== totalPages) return -1;
        lastPage = totalPages;
        for (const raw of data) {
          const item = raw as Record<string, unknown>;
          const publicUrl = String(item.public_url ?? '');
          const id = /\/public-vacancies\/([0-9]+)/i.exec(publicUrl)?.[1];
          if (!id) return -1;
          ids.add(id);
        }
        if (page >= totalPages) return ids.size;
        if (data.length === 0) return -1;
      } catch {
        return -1;
      }
    }
    return -1;
  }
  if (candidate.provider === 'kenjo') {
    if (!/^[a-z0-9][a-z0-9-]*$/i.test(candidate.slug)) return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const payload = JSON.parse(await response.text()) as Record<string, unknown>;
      if (!Array.isArray(payload.activePositions)) return -1;
      return payload.activePositions.filter((raw) => {
        const position = raw as Record<string, unknown>;
        return Boolean(String(position._id ?? '').trim() && String(position.customUrl ?? '').trim());
      }).length;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'polymer') {
    if (!/^[a-z0-9][a-z0-9-]*$/i.test(candidate.slug)) return -1;
    const ids = new Set<string>();
    let expectedCount: number | undefined;
    let expectedPages: number | undefined;
    for (let page = 1; page <= 50; page++) {
      const url = new URL(boardApi(candidate));
      url.searchParams.set('page', String(page));
      try {
        const response = await fetchImpl(url.toString(), {
          headers: { accept: 'application/json' },
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (response.status !== 200) return -1;
        const payload = JSON.parse(await response.text()) as Record<string, unknown>;
        const meta = payload.meta as Record<string, unknown> | undefined;
        const count = Number(meta?.count);
        const pages = Number(meta?.total);
        if (!Array.isArray(payload.items) || !Number.isInteger(count) || count < 0 ||
            !Number.isInteger(pages) || pages < 1) return -1;
        if (expectedCount !== undefined && (expectedCount !== count || expectedPages !== pages)) return -1;
        expectedCount = count;
        expectedPages = pages;
        for (const raw of payload.items) {
          const posting = raw as Record<string, unknown>;
          const id = Number(posting.id);
          if (Number.isInteger(id) && id > 0) ids.add(String(id));
        }
        if (meta?.is_last === true || page >= pages) return ids.size >= count ? ids.size : -1;
        if (payload.items.length === 0) return -1;
      } catch {
        return -1;
      }
    }
    return -1;
  }
  if (candidate.provider === 'recruitify') {
    if (!/^[a-z0-9][a-z0-9-]*$/i.test(candidate.slug)) return -1;
    const origin = 'https://' + candidate.slug.toLowerCase() + '.recruitify.ai';
    const ids = new Set<string>();
    for (let page = 1; page <= 200; page++) {
      try {
        await paceRecruitifyProbe();
        const response = await fetchImpl('https://api.recruitify.ai/apply/project?page=' + page, {
          headers: { accept: 'application/json', origin, referer: origin + '/' },
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (response.status !== 200) return -1;
        const payload = JSON.parse(await response.text()) as unknown;
        if (!Array.isArray(payload)) return -1;
        if (payload.length === 0) return ids.size;
        let added = 0;
        for (const raw of payload) {
          const posting = raw as Record<string, unknown>;
          const id = typeof posting.guid === 'string' ? posting.guid.trim() : '';
          if (id && !ids.has(id)) {
            ids.add(id);
            added += 1;
          }
        }
        if (added === 0) return -1;
      } catch {
        return -1;
      }
    }
    return -1;
  }
  if (candidate.provider === 'werecruit') {
    const [locale = '', tenant = ''] = candidate.slug.split('/');
    if (!/^[a-z]{2}$/i.test(locale) || !/^[a-z0-9][a-z0-9-]*$/i.test(tenant)) return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'text/html,application/xhtml+xml' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const body = await response.text();
      const marker = /window\.allOffers\s*=\s*/.exec(body);
      if (!marker) return 0;
      const after = body.slice(marker.index + marker[0].length);
      const opening = after.indexOf('[');
      if (opening < 0) return -1;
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
      if (end < 0) return -1;
      const items = JSON.parse(after.slice(opening, end)) as unknown;
      return Array.isArray(items) ? items.length : -1;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'senior') {
    if (!/^[a-z0-9][a-z0-9-]*$/i.test(candidate.slug)) return -1;
    const base = 'https://platform.senior.com.br/t/senior.com.br/bridge/1.0/anonymous/rest/hcm/careersmanagercandidate';
    try {
      const profileResponse = await fetchImpl(base + '/actions/getProfileIdBySubdomain', {
        method: 'POST',
        headers: { accept: 'application/json', 'content-type': 'application/json' },
        body: JSON.stringify({ subdomain: candidate.slug }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (profileResponse.status !== 200) return -1;
      const profile = JSON.parse(await profileResponse.text()) as Record<string, unknown>;
      const profileId = typeof profile.profileId === 'string' ? profile.profileId : '';
      if (!profileId) return -1;
      const ids = new Set<string>();
      let totalPages: number | undefined;
      for (let page = 0; page < 100; page++) {
        const response = await fetchImpl(boardApi(candidate), {
          method: 'POST',
          headers: { accept: 'application/json', 'content-type': 'application/json' },
          body: JSON.stringify({
            page,
            size: 50,
            filter: '',
            match: { companies: [{ id: profileId }], localizations: [] },
          }),
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (response.status !== 200) return -1;
        const payload = JSON.parse(await response.text()) as Record<string, unknown>;
        const pages = Number(payload.totalPages);
        if (!Array.isArray(payload.contents) || !Number.isInteger(pages) || pages < 1) return -1;
        if (totalPages !== undefined && totalPages !== pages) return -1;
        totalPages = pages;
        for (const raw of payload.contents) {
          const content = raw as Record<string, unknown>;
          const vacancy = content.vacancy as Record<string, unknown> | undefined;
          const id = typeof vacancy?.id === 'string' ? vacancy.id : '';
          if (id) ids.add(id);
        }
        if (page + 1 >= pages) return ids.size;
        if (payload.contents.length === 0) return -1;
      }
      return -1;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'loxo') {
    const [host = '', tenant = ''] = candidate.slug.split('/');
    if (!/^(?:[a-z0-9-]+\.)*app\.loxo\.co$/i.test(host) || !/^[a-z0-9][a-z0-9-]*$/i.test(tenant)) return -1;
    try {
      await paceLoxoProbe();
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'text/html,application/xhtml+xml' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const body = await response.text();
      const ids = new Set<string>();
      for (const match of body.matchAll(/href=["']([^"']*\/job\/([A-Za-z0-9=_-]+)(?:[?#][^"']*)?)["']/gi)) {
        try {
          const url = new URL(match[1]!, boardApi(candidate));
          if (url.protocol === 'https:' && url.hostname.toLowerCase() === host.toLowerCase()) ids.add(match[2]!);
        } catch {
          continue;
        }
      }
      return ids.size;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'hcshiring') {
    if (!/^[a-z0-9][a-z0-9-]*$/i.test(candidate.slug)) return -1;
    const ids = new Set<string>();
    let totalJobs: number | undefined;
    let totalPages: number | undefined;
    for (let page = 1; page <= 500; page++) {
      const url = new URL(boardApi(candidate));
      url.searchParams.set('page', String(page));
      try {
        const response = await fetchImpl(url.toString(), {
          headers: { accept: 'application/json' },
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (response.status !== 200) return -1;
        const payload = JSON.parse(await response.text()) as Record<string, unknown>;
        const meta = payload.meta as Record<string, unknown> | undefined;
        const jobs = payload.jobs;
        const declaredTotal = Number(meta?.totalJobs);
        const pages = Number(meta?.totalPages);
        if (!Array.isArray(jobs) || !Number.isInteger(declaredTotal) || declaredTotal < 0 ||
            !Number.isInteger(pages) || pages < 1) return -1;
        if (totalJobs !== undefined && (totalJobs !== declaredTotal || totalPages !== pages)) return -1;
        totalJobs = declaredTotal;
        totalPages = pages;
        for (const raw of jobs) {
          const item = raw as Record<string, unknown>;
          const id = typeof item.id === 'string' ? item.id.trim() : '';
          if (id) ids.add(id);
        }
        if (page >= pages) return ids.size === declaredTotal ? ids.size : -1;
        if (jobs.length === 0) return -1;
      } catch {
        return -1;
      }
    }
    return -1;
  }
  if (candidate.provider === 'meincheckin') {
    const board = candidate.slug.toLowerCase();
    if (!/^[a-z0-9][a-z0-9_-]*$/.test(board)) return -1;
    const hosts = ['www.mein-check-in.de', 'vr.mein-check-in.de'];
    const application = /initiativbewerbung/i;
    for (const host of hosts) {
      try {
        const response = await fetchImpl('https://' + host + '/' + encodeURIComponent(board), {
          headers: { accept: 'text/html,application/xhtml+xml' },
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (response.status === 404) continue;
        if (response.status !== 200) return -1;
        const finalUrl = new URL(response.url);
        if (!finalUrl.hostname.toLowerCase().endsWith('mein-check-in.de') ||
            finalUrl.pathname.replace(/\/+$/, '') !== '/' + board) return -1;
        const body = await response.text();
        const ids = new Set<string>();
        for (const match of body.matchAll(/<a\b[^>]*>[\s\S]*?<\/a>/gi)) {
          const anchor = match[0] ?? '';
          if (!/\bclass=["'][^"']*\bmainmenu_position_link\b[^"']*["']/i.test(anchor)) continue;
          const href = /href=["']([^"']+)["']/i.exec(anchor)?.[1]?.trim() ?? '';
          const title = (match[0] ?? '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
          const id = new RegExp('^/' + board + '/position-([0-9]+)$', 'i').exec(href)?.[1];
          if (id && title && !application.test(title)) ids.add(id);
        }
        return ids.size;
      } catch {
        continue;
      }
    }
    return -1;
  }
  if (candidate.provider === 'spark') {
    if (!/^[a-z0-9][a-z0-9-]*$/i.test(candidate.slug)) return -1;
    const ids = new Set<string>();
    let pageCount: number | undefined;
    for (let page = 1; page <= 100; page++) {
      const url = new URL(boardApi(candidate));
      url.searchParams.set('pageNumber', String(page));
      try {
        const response = await fetchImpl(url.toString(), {
          headers: { accept: 'application/json', 'X-workspace': candidate.slug },
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (response.status !== 200) return -1;
        const payload = JSON.parse(await response.text()) as Record<string, unknown>;
        if (!Array.isArray(payload.items)) return -1;
        const pages = Number(payload.pageCount);
        if (!Number.isInteger(pages) || pages < 1) return -1;
        if (pageCount !== undefined && pageCount !== pages) return -1;
        pageCount = pages;
        for (const raw of payload.items) {
          const item = raw as Record<string, unknown>;
          const id = typeof item.id === 'number' ? String(item.id) : String(item.id ?? '');
          if (Number(item.vacancyStatusId) === 20 && /^[1-9][0-9]*$/.test(id)) ids.add(id);
        }
        if (page >= pages) return ids.size;
        if (payload.items.length === 0) return -1;
      } catch {
        return -1;
      }
    }
    return -1;
  }
  if (candidate.provider === 'erecruiter') {
    if (!/^[a-f0-9]{32}$/i.test(candidate.slug)) return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'application/json, text/javascript, */*' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      let body = (await response.text()).trim().replace(/;$/, '').trim();
      if (body.startsWith('(') && body.endsWith(')')) body = body.slice(1, -1);
      const envelope = JSON.parse(body) as Record<string, unknown>;
      const fragment = typeof envelope.htm === 'string' ? envelope.htm : '';
      if (!fragment) return -1;
      let total = -1;
      for (const match of fragment.matchAll(/<tr\b([^>]*)>/gi)) {
        const attrs = match[1] ?? '';
        if (/\bskkresult\s*=\s*["']offer["']/i.test(attrs)) continue;
        const count = /\btr\s*=\s*["']([0-9]+)["']/i.exec(attrs)?.[1];
        if (count) total = Number(count);
      }
      return Number.isInteger(total) && total >= 0 ? total : -1;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'umantis') {
    if (!/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/i.test(candidate.slug)) return -1;
    let next = boardApi(candidate);
    const ids = new Set<string>();
    for (let page = 1; next && page <= 200; page++) {
      try {
        const response = await fetchImpl(next, {
          headers: { accept: 'text/html,application/xhtml+xml' },
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (response.status !== 200) return -1;
        const body = await response.text();
        let added = 0;
        for (const match of body.matchAll(/<a\b[^>]*href=["']([^"']*)["'][^>]*>/gi)) {
          const raw = match[1] ?? '';
          try {
            const url = new URL(raw, next);
            if (url.protocol !== 'https:' || url.hostname.toLowerCase() !== candidate.slug.toLowerCase()) continue;
            const id = /^\/Vacancies\/([0-9]+)\/Description\/[0-9]+/i.exec(url.pathname)?.[1];
            if (id && !ids.has(id)) {
              ids.add(id);
              added += 1;
            }
          } catch {
            continue;
          }
        }
        const href = /data-pagination-next-href=["']([^"']*)["']/i.exec(body)?.[1] ?? '';
        if (!href) return ids.size;
        if (added === 0) return -1;
        next = new URL(href, next).toString();
      } catch {
        return -1;
      }
    }
    return -1;
  }
  if (candidate.provider === 'cvwarehouse') {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(candidate.slug)) return -1;
    const baseUrl = boardApi(candidate);
    const ids = new Set<string>();
    const sections = new Set<string>();
    const inspect = (body: string): boolean => {
      if (!/<body\b[^>]*class=["'][^"']*\bhome\b/i.test(body)) return false;
      for (const match of body.matchAll(/<a\b[^>]*>[\s\S]*?<\/a>/gi)) {
        const anchor = match[0] ?? '';
        const className = /class=["']([^"']*)["']/i.exec(anchor)?.[1] ?? '';
        const title = (anchor.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/\s+/g, ' ')).trim();
        if (/\bjobLink\b/i.test(className) && !/candidatura[s]? espont|spontane? sollicitatie|spontaneous application|open application|open sollicitatie|candidature spontan|initiativbewerbung/i.test(title)) {
          const id = /data-jobid=["']([^"']+)["']/i.exec(anchor)?.[1];
          if (id) ids.add(id);
        }
        const href = /href=["']([^"']+)["']/i.exec(anchor)?.[1] ?? '';
        if (!href) continue;
        try {
          const url = new URL(href.replace(/&amp;/gi, '&'), baseUrl);
          if (url.protocol !== 'https:' || url.hostname.toLowerCase() !== 'jobpage.cvwarehouse.com' ||
              (url.pathname !== '/' && url.pathname !== '')) continue;
          if (url.searchParams.get('companyGuid')?.toLowerCase() !== candidate.slug.toLowerCase()) continue;
          const section = url.searchParams.get('section') ?? '';
          if (/^[0-9a-f-]{36}$/i.test(section)) sections.add(section);
        } catch {
          continue;
        }
      }
      return true;
    };
    try {
      await paceCvwarehouseProbe();
      const homeResponse = await fetchImpl(baseUrl, {
        headers: { accept: 'text/html,application/xhtml+xml' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (homeResponse.status !== 200 || !inspect(await homeResponse.text())) return -1;
      if (sections.size > 100) return -1;
      for (const section of sections) {
        const url = new URL(baseUrl);
        url.searchParams.set('section', section);
        await paceCvwarehouseProbe();
        const response = await fetchImpl(url.toString(), {
          headers: { accept: 'text/html,application/xhtml+xml' },
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (response.status !== 200 || !inspect(await response.text())) return -1;
      }
      return ids.size;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'idealtraits') {
    if (!/^[1-9][0-9]*$/.test(candidate.slug)) return -1;
    try {
      await paceIdealtraitsProbe();
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const payload = JSON.parse(await response.text()) as Record<string, unknown>;
      const count = Number(payload.jobcount);
      return typeof payload.joblist === 'string' && Number.isInteger(count) && count >= 0 ? count : -1;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'recrutei') {
    if (!/^[a-z0-9][a-z0-9-]*$/i.test(candidate.slug)) return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        method: 'POST',
        headers: { accept: 'application/json', 'content-type': 'application/json' },
        body: JSON.stringify({ search: '' }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const payload = JSON.parse(await response.text()) as Record<string, unknown>;
      const data = payload.data as Record<string, unknown> | undefined;
      const total = Number(data?.total);
      const departments = data?.vacancies;
      if (!Array.isArray(departments) || !Number.isInteger(total) || total < 0) return -1;
      const count = departments.reduce((sum, raw) => {
        const department = raw as Record<string, unknown>;
        return sum + (Array.isArray(department.items) ? department.items.length : 0);
      }, 0);
      return count === total ? count : -1;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'potok') {
    if (!/^[a-z0-9][a-z0-9-]*$/i.test(candidate.slug)) return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'text/html,application/xhtml+xml' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const body = await response.text();
      if (!/class=["'][^"']*\bpostings-wrapper\b/i.test(body)) return -1;
      return new Set([...body.matchAll(/href=["'][^"']*\/open\/jobs\/([0-9]+)(?:[?#"']|$)/gi)].map((match) => match[1])).size;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'epreselec') {
    if (!/^[a-z0-9][a-z0-9-]*$/i.test(candidate.slug)) return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'text/html,application/xhtml+xml' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const body = await response.text();
      const total = /<[^>]*class=["'][^"']*\btotal-vacancies\b[^"']*["'][^>]*>([\s\S]*?)<\/[^>]+>/i.exec(body)?.[1] ?? '';
      const digits = /Total ofertas:\s*([0-9]+)/i.exec(total.replace(/<[^>]*>/g, ' '))?.[1];
      if (digits) return Number(digits);
      return /id=["']ctl00_CPH_Body_pnlVacanciesList["']/i.test(body) ? 0 : -1;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'luxoft') {
    if (candidate.slug.toLowerCase() !== 'career.luxoft.com') return -1;
    const ids = new Set<string>();
    for (let page = 1; page <= 100; page++) {
      const url = new URL(boardApi(candidate));
      if (page > 1) url.searchParams.set('page', String(page));
      try {
        const response = await fetchImpl(url.toString(), {
          headers: { accept: 'text/html,application/xhtml+xml' },
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (response.status !== 200) return -1;
        const body = await response.text();
        const before = ids.size;
        for (const match of body.matchAll(/href=["']([^"']+)["']/gi)) {
          try {
            const url = new URL((match[1] ?? '').replace(/&amp;/gi, '&'), boardApi(candidate));
            const id = /^\/jobs\/[^/?#]*-(\d+)(?:[/?#]|$)/i.exec(url.pathname)?.[1];
            if (url.protocol === 'https:' && url.hostname.toLowerCase() === candidate.slug.toLowerCase() && id) ids.add(id);
          } catch {
            continue;
          }
        }
        if (page > 1 && ids.size === before) return ids.size;
        if (page === 100) return -1;
      } catch {
        return -1;
      }
    }
    return -1;
  }
  if (candidate.provider === 'njoyn') {
    const [tenant = '', site = '', clid = ''] = candidate.slug.toLowerCase().split('/');
    if (!/^[a-z0-9-]+$/.test(tenant) || !/^[a-z0-9_-]+$/.test(site) || !/^[0-9]+$/.test(clid) ||
        tenant === 'clients') return -1;
    const ids = new Set<string>();
    let lastPage: number | undefined;
    for (let page = 1; page <= 200; page++) {
      const query = new URLSearchParams({ NTKN: 'c', clid, Page: 'joblisting', lang: '1', pn: String(page) });
      const url = 'https://' + tenant + '.njoyn.com/' + site + '/xweb/xweb.asp?' + query.toString();
      try {
        await paceNjoynProbe();
        const response = await fetchImpl(url, {
          headers: { accept: 'text/html,application/xhtml+xml' },
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (response.status !== 200) return -1;
        const body = await response.text();
        if (/XWP10022|Radware Block Page|validate\.perfdrive\.com/i.test(body)) return -1;
        const pager = /Page\s+(\d+)\s+of\s+(\d+)/i.exec(body);
        const hasTable = /class=["'][^"']*\\btable-result-search\\b|id=["']searchtable["']/i.test(body);
        if (!pager) {
          if (page === 1 && !hasTable && /no (?:current )?(?:openings|vacancies|jobs)/i.test(body)) return 0;
          return -1;
        }
        const current = Number(pager[1]);
        const pages = Number(pager[2]);
        if (current !== page || !Number.isInteger(pages) || pages < 1 ||
            (lastPage !== undefined && lastPage !== pages)) return -1;
        lastPage = pages;
        const decoded = body.replace(/&amp;/gi, '&');
        const pageIds = [...decoded.matchAll(/[?&](?:Jobid)=([^&#"'\s]+)/gi)].map((match) => decodeURIComponent(match[1] ?? '')).filter(Boolean);
        if (!hasTable && pageIds.length === 0) return -1;
        for (const id of pageIds) ids.add(id);
        if (page >= pages) return ids.size;
        if (pageIds.length === 0) return -1;
      } catch {
        return -1;
      }
    }
    return -1;
  }
  if (candidate.provider === 'brassring') {
    const m = /^([^?]+)\?partnerid=([0-9]+)&siteid=([0-9]+)$/i.exec(candidate.slug);
    if (!m?.[1] || !m?.[2] || !m?.[3] || !/^[a-z0-9.-]+\.brassring\.com$/i.test(m[1])) return -1;
    const host = m[1].toLowerCase();
    const partner = m[2];
    const site = m[3];
    const home = 'https://' + host + '/TGnewUI/Search/Home/Home?' +
      new URLSearchParams({ partnerid: partner, siteid: site }).toString();
    try {
      const homeResponse = await fetchImpl(home, {
        headers: { accept: 'text/html,application/xhtml+xml' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (homeResponse.status !== 200) return -1;
      const html = await homeResponse.text();
      const token = /<input\b(?=[^>]*\bname=["']__RequestVerificationToken["'])(?=[^>]*\bvalue=["']([^"']+)["'])[^>]*>/i.exec(html)?.[1] ?? '';
      const encrypted = /<input\b(?=[^>]*\bid=["']CookieValue["'])(?=[^>]*\bvalue=["']([^"']+)["'])[^>]*>/i.exec(html)?.[1] ?? '';
      if (!token || !encrypted) return -1;
      const headerBag = homeResponse.headers as unknown as { getSetCookie?: () => string[]; get: (name: string) => string | null };
      const rawCookies = headerBag.getSetCookie?.() ?? [headerBag.get('set-cookie') ?? ''];
      const cookies = rawCookies.map((value) => value.split(';', 1)[0]!.trim()).filter(Boolean).join('; ');
      const body = JSON.stringify({
        PartnerID: partner,
        SiteID: site,
        Keyword: '',
        Location: '',
        KeywordCustomSolrFields: '',
        LocationCustomSolrFields: '',
        LinkID: '',
        Latitude: 0,
        Longitude: 0,
        FacetFilterFields: { Facet: [] },
        PowerSearchOptions: { PowerSearchOption: [] },
        SortType: 'LastUpdated',
        PageNumber: 1,
        EncryptedSessionValue: encrypted,
      });
      const response = await fetchImpl('https://' + host + '/TgNewUI/Search/Ajax/ProcessSortAndShowMoreJobs', {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          RFT: token,
          Referer: home,
          ...(cookies ? { Cookie: cookies } : {}),
        },
        body,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const payload = JSON.parse(await response.text()) as Record<string, unknown>;
      return Number.isInteger(Number(payload.JobsCount)) && Number(payload.JobsCount) >= 0
        ? Number(payload.JobsCount)
        : -1;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'trinethire') {
    if (!/^[0-9]+(?:-[a-z0-9-]+)?$/i.test(candidate.slug)) return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'text/html,application/xhtml+xml' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const body = await response.text();
      const rows = body.match(/<tr\b[^>]*class=["'][^"']*\bjob\b[^"']*["'][^>]*>/gi) ?? [];
      if (rows.length === 0 && !/jobs|career/i.test(body)) return -1;
      return rows.length;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'vention') {
    if (candidate.slug.toLowerCase() !== 'join.ventionteams.com') return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const payload = JSON.parse(await response.text()) as Record<string, unknown>;
      const meta = payload.meta as Record<string, unknown> | undefined;
      const count = Number(meta?.total_count);
      return Array.isArray(payload.items) && Number.isFinite(count) && count >= 0 ? count : -1;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'talenthr') {
    if (!/^[a-z0-9][a-z0-9-]*$/i.test(candidate.slug)) return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'text/html,application/xhtml+xml' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const html = await response.text();
      const raw = /<script\b[^>]*\bid=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script\s*>/i.exec(html)?.[1];
      if (!raw) return -1;
      const payload = JSON.parse(raw) as Record<string, unknown>;
      const props = payload.props as Record<string, unknown> | undefined;
      const pageProps = props?.pageProps as Record<string, unknown> | undefined;
      return Array.isArray(pageProps?.positions) ? pageProps!.positions.length : -1;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'careerspage') {
    if (!/^[a-z0-9][a-z0-9-]*$/i.test(candidate.slug)) return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'text/html,application/xhtml+xml' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const body = await response.text();
      return new Set([...body.matchAll(/\/jobs\/([0-9a-fA-F-]{36})(?:[/?#"' ]|$)/gi)].map((match) => match[1])).size;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'hrmanager') {
    if (!/^[A-Za-z0-9_-]+$/.test(candidate.slug)) return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const body = JSON.parse(await response.text()) as Record<string, unknown>;
      const status = body.TransactionStatus as Record<string, unknown> | undefined;
      const count = Number(body.PositionCountSearch);
      return status?.StatusCode === 0 && String(body.CustomerAlias).toLowerCase() === candidate.slug.toLowerCase() &&
        Number.isFinite(count) && count >= 0 ? count : -1;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'hiringroom') {
    if (!/^[a-z0-9][a-z0-9-]*$/i.test(candidate.slug)) return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        method: 'POST',
        headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' },
        body: 'selectedPage=1&typePortal=external',
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const payload = JSON.parse(await response.text()) as Record<string, unknown>;
      const data = payload.data as Record<string, unknown> | undefined;
      const total = Number(data?.total_vacancies);
      return payload.result === 'success' && Number.isFinite(total) && total >= 0 ? total : -1;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'briefhq') {
    if (!/^briefhq\.ai\/careers\/?$/i.test(candidate.slug)) return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'text/html,application/xhtml+xml' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const body = await response.text();
      const postings = body.match(/"@type"\s*:\s*"?JobPosting"?/gi) ?? [];
      return postings.length;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'harri') {
    if (!/^[a-z0-9][a-z0-9-]*$/i.test(candidate.slug)) return -1;
    try {
      const lookup = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (lookup.status !== 200) return -1;
      const lookupBody = JSON.parse(await lookup.text()) as Record<string, unknown>;
      const profile = lookupBody.data as Record<string, unknown> | undefined;
      const brandId = Number(profile?.id);
      if (!Number.isFinite(brandId) || !brandId || profile?.type !== 'brand' || profile.is_archived === true) return -1;
      const search = await fetchImpl('https://gateway.harri.com/core/api/v1/harri_search/search_jobs', {
        method: 'POST',
        headers: { accept: 'application/json', 'content-type': 'application/json' },
        body: JSON.stringify({
          start: 0,
          size: 100,
          source: 'web',
          brand_level_ids: [brandId],
          sort: ['publish_date'],
          sort_type: 'desc',
          flow: 'CAREER_PORTAL',
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (search.status !== 200) return -1;
      const searchBody = JSON.parse(await search.text()) as Record<string, unknown>;
      const data = searchBody.data as Record<string, unknown> | undefined;
      const hits = Number(data?.hits);
      return Number.isFinite(hits) && hits >= 0 ? hits : -1;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'pyjamahr') {
    if (!/^[a-z0-9][a-z0-9-]*$/i.test(candidate.slug)) return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const payload = JSON.parse(await response.text()) as Record<string, unknown>;
      return Array.isArray(payload.results) ? payload.results.length : -1;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'livehire') {
    if (!/^[a-z0-9][a-z0-9_-]*$/i.test(candidate.slug)) return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        method: 'POST',
        headers: { accept: 'application/json', 'content-type': 'application/json' },
        body: JSON.stringify({
          keywords: null,
          categories: [],
          segmentCodes: [candidate.slug],
          workTypes: [],
          flexibleWorkOptions: [],
          page: 1,
          pageSize: 100,
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const payload = JSON.parse(await response.text()) as Record<string, unknown>;
      return Array.isArray(payload.jobs) && Number.isFinite(Number(payload.totalCount))
        ? Number(payload.totalCount)
        : -1;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'hirehive') {
    if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(candidate.slug)) return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const payload = JSON.parse(await response.text()) as Record<string, unknown>;
      const meta = payload.meta as Record<string, unknown> | undefined;
      const count = Number(meta?.total_items);
      return Array.isArray(payload.items) && Number.isFinite(count) && count >= 0 ? count : -1;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'jobspage') {
    if (!/^[a-z0-9][a-z0-9-]*$/i.test(candidate.slug)) return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'text/html,application/xhtml+xml' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const html = await response.text();
      const raw = /<script\b[^>]*\bid=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script\s*>/i.exec(html)?.[1];
      if (!raw) return -1;
      const payload = JSON.parse(raw) as Record<string, unknown>;
      const props = payload.props as Record<string, unknown> | undefined;
      const pageProps = props?.pageProps as Record<string, unknown> | undefined;
      return Array.isArray(pageProps?.jobsData) ? pageProps!.jobsData.length : -1;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'taleobe') {
    const [org = '', cws = ''] = candidate.slug.split(':');
    if (!/^[A-Z0-9_]+$/i.test(org) || !/^[0-9]+$/.test(cws)) return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'application/rss+xml, application/xml, text/xml' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const body = await response.text();
      if (!/<rss(?:\s|>)/i.test(body) || !/<channel(?:\s|>)/i.test(body)) return -1;
      return (body.match(/<item(?:\s[^>]*)?>/gi) ?? []).length;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'opencats') {
    if (!/^[a-z0-9.-]+\.[a-z]{2,}(?:\/[a-z0-9._-]+)*$/i.test(candidate.slug)) return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'text/html,application/xhtml+xml' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const body = await response.text();
      const ids = new Set([...body.matchAll(/[?&]p=showJob[^"']*[&]ID=(\d+)/gi)].map((match) => match[1]));
      if (ids.size > 0) return ids.size;
      return /OpenCATS|career portal/i.test(body) ? 0 : -1;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'easycruit') {
    if (!/^[a-z0-9][a-z0-9-]*$/i.test(candidate.slug)) return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'application/xml, text/xml' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const body = await response.text();
      if (!/<VacancyList(?:\s|>)/i.test(body)) return -1;
      return (body.match(/<Vacancy(?:\s|>)/gi) ?? []).length;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'darwinbox') {
    if (!/^[a-z0-9][a-z0-9-]*\.darwinbox\.(?:in|com)$/i.test(candidate.slug)) return -1;
    const url = boardApi(candidate);
    const headers = { accept: 'application/json', 'content-type': 'application/json' };
    const body = JSON.stringify({ page: 1, limit: 100 });
    try {
      const response = await fetchImpl(url, {
        method: 'POST',
        headers,
        body,
        signal: AbortSignal.timeout(timeoutMs),
      });
      let textBody = '';
      if (response.status === 200) textBody = await response.text();
      else if (response.status === 403) {
        const fallback = await fetchWithStealthFallback(url, { method: 'POST', headers, body });
        if (fallback.status < 200 || fallback.status >= 300) return -1;
        textBody = fallback.body;
      } else return -1;
      const payload = JSON.parse(textBody) as Record<string, unknown>;
      return payload.status === 'success' && Array.isArray(payload.data) && Number.isFinite(Number(payload.job_counts))
        ? Number(payload.job_counts)
        : -1;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'bullhorn') {
    if (!/^[0-9]+:[a-z0-9]+$/i.test(candidate.slug)) return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const body = JSON.parse(await response.text()) as Record<string, unknown>;
      const total = Number(body.total);
      if (Number.isFinite(total) && total >= 0) return total;
      return Array.isArray(body.data) ? body.data.length : -1;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'dover') {
    if (!/^[a-z0-9][a-z0-9-]*$/i.test(candidate.slug)) return -1;
    try {
      const resolved = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (resolved.status !== 200) return -1;
      const client = JSON.parse(await resolved.text()) as Record<string, unknown>;
      const clientId = typeof client.id === 'string' ? client.id : '';
      if (!clientId) return -1;
      const url = 'https://app.dover.com/api/v1/careers-page/' + encodeURIComponent(clientId) + '/jobs?limit=300&offset=0';
      const response = await fetchImpl(url, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const body = JSON.parse(await response.text()) as Record<string, unknown>;
      return Array.isArray(body.results)
        ? body.results.filter((item) => {
            const posting = item as Record<string, unknown>;
            return posting.is_published === true && posting.is_sample !== true;
          }).length
        : -1;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'concludis') {
    if (!/^[a-z0-9][a-z0-9-]*$/i.test(candidate.slug)) return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'text/html,application/xhtml+xml' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const body = await response.text();
      const summary = /<[^>]*class=["'][^"']*\bstellensum\b[^"']*["'][^>]*>([\s\S]*?)<\/[^>]+>/i.exec(body)?.[1] ?? '';
      const normalized = summary.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
      const count = /([0-9]+)\s+Stellen?\s+gefunden/i.exec(normalized)?.[1];
      if (count) return Number(count);
      return /keine offenen Stellen/i.test(normalized) ? 0 : -1;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'clinch') {
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(candidate.slug)) return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'application/xml, text/xml' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const body = await response.text();
      if (!/<urlset(?:\s|>)/i.test(body)) return -1;
      return new Set([...body.matchAll(/<loc[^>]*>[^<]*\/jobs\/([^/<]+)<\/loc>/gi)].map((match) => match[1])).size;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'eploy') {
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(candidate.slug)) return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'application/xml, text/xml' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const body = await response.text();
      if (!/<urlset(?:\s|>)/i.test(body) || /<sitemapindex(?:\s|>)/i.test(body)) return -1;
      return new Set([...body.matchAll(/<loc[^>]*>[^<]*\/vacancies\/(\d+)\/[^<]+<\/loc>/gi)].map((match) => match[1])).size;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'beesite') {
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(candidate.slug)) return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const payload = JSON.parse(await response.text()) as Record<string, unknown>;
      const result = payload.SearchResult as Record<string, unknown> | undefined;
      const count = Number(result?.SearchResultCountAll);
      return Number.isFinite(count) && count >= 0 ? count : -1;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'catchtalents') {
    if (!/^[1-9][0-9]{0,17}$/.test(candidate.slug)) return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const payload = JSON.parse(await response.text()) as Record<string, unknown>;
      return Array.isArray(payload.results) && Number.isFinite(Number(payload.total))
        ? Number(payload.total)
        : -1;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'catsone') {
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(candidate.slug)) return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'text/html,application/xhtml+xml' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const body = await response.text();
      const ids = new Set([...body.matchAll(/\/careers\/\d+\/jobs\/(\d+)(?:[/?#"' ]|$)/gi)].map((match) => match[1]));
      if (ids.size > 0) return ids.size;
      return /catsone\.com|data-label=["']Location/i.test(body) ? 0 : -1;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'odoo') {
    if (!/^[a-z0-9.-]+\.[a-z]{2,}(?:\/[a-z]{2})?$/i.test(candidate.slug)) return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'text/html,application/xhtml+xml' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const body = await response.text();
      const ids = new Set([...body.matchAll(/\/(?:[a-z]{2}\/)?jobs\/(?:detail\/)?[^/"'?#\s]+-(\d+)(?:[/?#"' ]|$)/gi)].map((match) => match[1]));
      if (ids.size > 0) return ids.size;
      return /itemtype=["']https?:\/\/schema\.org\/JobPosting/i.test(body) ? 0 : -1;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'talentbrew') {
    if (!/^[a-z0-9.-]+\.[a-z]{2,}(?:\/[a-z]{2}(?:-[a-z]{2})?)?$/i.test(candidate.slug)) return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const payload = JSON.parse(await response.text()) as Record<string, unknown>;
      const fragment = typeof payload.results === 'string' ? payload.results : '';
      const opening = /<section\b(?=[^>]*\bid=["']search-results["'])[^>]*>/i.exec(fragment)?.[0] ?? '';
      const pages = Number(/data-total-pages=["'](\d+)["']/i.exec(opening)?.[1]);
      if (!Number.isInteger(pages) || pages < 1 || pages > 100) return -1;
      const ids = new Set([...fragment.matchAll(/<a\b[^>]*\bdata-job-id=["']([^"']+)["'][^>]*>/gi)].map((match) => match[1]));
      return ids.size;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'enlizt') {
    if (!/^[a-z0-9][a-z0-9-]*$/i.test(candidate.slug)) return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'text/html,application/xhtml+xml' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const body = await response.text();
      return new Set([...body.matchAll(/\/vagas\/([^/?#"' ]+)(?:[/?#"' ]|$)/gi)].map((match) => match[1])).size;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'likeit') {
    if (!/^[a-z0-9][a-z0-9-]*$/i.test(candidate.slug)) return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'application/rss+xml, application/xml, text/xml' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      const body = await response.text();
      if (!/<rss(?:\s|>)/i.test(body) || !/<channel(?:\s|>)/i.test(body)) return -1;
      return new Set([...body.matchAll(/<link>([^<]*[?&]id=([^&<]+)[^<]*)<\/link>/gi)].map((match) => match[2])).size;
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'talentlyft') {
    if (!/^[a-z0-9][a-z0-9-]*$/i.test(candidate.slug)) return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'application/xml, text/xml' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      return countJobs(candidate.provider, await response.text());
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'emply') {
    const host = candidate.slug.includes('.') ? candidate.slug : candidate.slug + '.career.emply.com';
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(host)) return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        method: 'POST',
        headers: { accept: 'application/json', 'content-type': 'application/json' },
        body: JSON.stringify({ count: 100, offset: 0, filters: [] }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      return countJobs(candidate.provider, await response.text());
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'firefish') {
    if (!/^[a-z0-9.-]+\\.[a-z]{2,}$/i.test(candidate.slug)) return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'application/rss+xml, application/xml, text/xml' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      return countJobs(candidate.provider, await response.text());
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'homerun') {
    if (!/^[a-z0-9][a-z0-9-]*$/i.test(candidate.slug)) return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'application/atom+xml, application/xml, text/xml' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      return countJobs(candidate.provider, await response.text());
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'peopleforce') {
    if (!/^[a-z0-9][a-z0-9-]*$/i.test(candidate.slug)) return -1;
    try {
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'text/html,application/xhtml+xml' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      return countJobs(candidate.provider, await response.text());
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'inhire') {
    try {
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'application/json', 'X-Tenant': candidate.slug },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      return countJobs(candidate.provider, await response.text());
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'hibob') {
    try {
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'application/json', referer: `https://${candidate.slug}.careers.hibob.com/jobs` },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      return countJobs(candidate.provider, await response.text());
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'feishujobs') {
    try {
      return await feishujobsBoardJobs(candidate.slug, fetchImpl, timeoutMs);
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'pageup') {
    try {
      const response = await fetchImpl(boardApi(candidate), {
        headers: { accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return -1;
      return countJobs(candidate.provider, await response.text());
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'rexx') {
    try {
      return await rexxBoardJobs(candidate.slug, fetchImpl, timeoutMs);
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'herp') {
    try {
      return await herpBoardJobs(candidate.slug, fetchImpl, timeoutMs);
    } catch {
      return -1;
    }
  }
  if (candidate.provider === 'digitalrecruiters') {
    if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i.test(candidate.slug)) {
      return -1;
    }
    try {
      return await digitalRecruitersBoardJobs(candidate.slug, fetchImpl, timeoutMs);
    } catch {
      return -1;
    }
  }
  const validSlug = candidate.provider === 'eightfold'
    ? /^[a-z0-9.-]{3,255}\/[a-z0-9.-]{3,255}$/i.test(candidate.slug)
    : SLUG.test(candidate.slug);
  if (!validSlug) return -1;
  try {
    const response = await fetchImpl(boardApi(candidate), {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.status !== 200) return -1;
    return countJobs(candidate.provider, await response.text());
  } catch {
    return -1;
  }
}
