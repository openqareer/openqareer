/**
 * B641: companies, their sites and ATS boards from the open freehire.me API into
 * company_directory. Vacancies are not imported: the job links only tell which
 * board a company uses. A board counts when its slug belongs to the company and,
 * where the provider has a public API, that API lists jobs.
 */
import type { DatabaseSync, StatementSync } from 'node:sqlite';
import { boardBelongsToCompany } from '../../vacancies/corporateSourceQuality';
import { boardJobs, PROVIDER_NAMES, type DiscoveredProvider } from '../siteDiscovery/atsBoards';
import { isPublicHost } from '../siteDiscovery/siteDiscovery';
import type { FreehireCompanyCard } from './freehireClient';
import { PRIVATE_EMPLOYER, publicEmployerName } from '../../../shared/privateEmployer';
import { recordCompanyPlacements } from '../placement/placementWriter';

export interface FoundBoard {
  readonly provider: string;
  readonly slug: string;
  readonly publicUrl?: string | null;
  /** The FreeHire company page explicitly attached this job to the same company slug. */
  readonly companyMatched?: boolean;
}

const JOB_URL_BOARDS: readonly [RegExp, string][] = [
  [/^https?:\/\/(?:job-)?boards(?:\.eu)?\.greenhouse\.io\/(?:embed\/job_app\?for=)?([\w-]+)/i, 'greenhouse'],
  [/^https?:\/\/jobs(?:\.eu)?\.lever\.co\/([\w.-]+)/i, 'lever'],
  [/^https?:\/\/jobs\.ashbyhq\.com\/([\w.-]+)/i, 'ashby'],
  [/^https?:\/\/apply\.workable\.com\/(?!j\/)([\w-]+)/i, 'workable'],
  [/^https?:\/\/(?!www\.)([\w-]+)\.recruitee\.com/i, 'recruitee'],
  [/^https?:\/\/(?:careers|jobs)\.smartrecruiters\.com\/([\w-]+)/i, 'smartrecruiters'],
  [/^https?:\/\/(?!www\.)([\w-]+)\.breezy\.hr/i, 'breezy'],
  [/^https?:\/\/(?!www\.)([\w-]+)\.pinpointhq\.com/i, 'pinpoint'],
  [/^https?:\/\/(?!www\.)([\w-]+)\.jobs\.personio\.(?:de|com)/i, 'personio'],
  [/^https?:\/\/(?!www\.)([\w-]+)\.bamboohr\.com/i, 'bamboohr'],
  [/^https?:\/\/(?!www\.)([\w-]+)\.teamtailor\.com/i, 'teamtailor'],
  [/^https?:\/\/(?!portal\.)([a-z0-9-]+)\.gupy\.io(?:\/|$)/i, 'gupy'],
  [/^https?:\/\/(?:[a-z0-9-]+)\.careerplug\.com(?:\/|$)/i, 'careerplug'],
  [/^https?:\/\/(?:[a-z0-9-]+)\.applytojob\.com(?:\/|$)/i, 'jazzhr'],
  [/^https?:\/\/(?:[a-z0-9-]+)\.betterteam\.com(?:\/|$)/i, 'betterteam'],
  [/^https?:\/\/careers\.hireology\.com\/([a-z0-9-]+)/i, 'hireology'],
  [/^https?:\/\/ats\.rippling\.com\/([a-z0-9-]+)\/jobs/i, 'rippling'],
  [/^https?:\/\/(?:[a-z0-9-]+)\.vagas\.solides\.com\.br/i, 'solides'],
  [/^https?:\/\/(?:www\.)?careers-page\.com\/([a-z0-9._-]+)\/job\//i, 'manatal'],
  [/^https?:\/\/careers-([a-z0-9._-]+)\.icims\.com(?:\/|$)/i, 'icims'],
  [/^https?:\/\/jobs\.jobvite\.com\/([a-z0-9-]+)(?:\/jobs|\/job\/)/i, 'jobvite'],
  [/^https?:\/\/(k[0-9]{3,7})\.coveto\.de(?:\/|$)/i, 'coveto'],
  [/^https?:\/\/(?:www\.)?recruiterflow\.com\/(?!api(?:\/|$)|assets(?:\/|$)|blog(?:\/|$)|careers(?:\/|$)|jobs(?:\/|$))([a-z0-9-]+)(?:\/|$)/i, 'recruiterflow'],
  [/^https?:\/\/herp\.careers\/v1\/([a-z0-9-]+)(?:\/|$)/i, 'herp'],
  [/^https?:\/\/([a-z0-9-]+)\.applicantstack\.com(?:\/|$)/i, 'applicantstack'],
  [/^https?:\/\/([a-z0-9-]+)\.freshteam\.com(?:\/|$)/i, 'freshteam'],
  [/^https?:\/\/([a-z0-9.-]+\.(?:talent-soft\.com|profils\.org))(?:\/|$)/i, 'talentsoft'],
  [/^https?:\/\/([a-z0-9-]+)\.careers\.hibob\.com(?:\/|$)/i, 'hibob'],
  [/^https?:\/\/([a-z0-9-]+)\.easyapply\.co(?:\/|$)/i, 'gethired'],
  [/^https?:\/\/([a-z0-9-]+)\.traffit\.com(?:\/|$)/i, 'traffit'],
  [/^https?:\/\/([a-z0-9.-]+\.bizneo\.cloud)(?:\/|$)/i, 'bizneo'],
  [/^https?:\/\/([a-z0-9-]+)\.inhire\.app(?:\/|$)/i, 'inhire'],
  [/^https?:\/\/jobs\.deel\.com\/([a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*)\/job-details\//i, 'deel'],
  [/^https?:\/\/recruit\.hirebridge\.com\/v3\/CareerCenter\/v2\/details\.aspx\?[^#]*?cid=([0-9]+)/i, 'hirebridge'],
  [/^https?:\/\/([a-z0-9-]+)\.hireclick\.com\/jb\//i, 'hireclick'],
  [/^https?:\/\/([a-z0-9-]+)\.oorwin\.com\/careers\//i, 'oorwin'],
  [/^https?:\/\/jobs\.humanbit\.ai\/([a-z0-9][a-z0-9-]*)\/jobs\//i, 'humanbit'],
  [/^https?:\/\/([a-z0-9-]+)\.scalis\.ai\/job\//i, 'scalis'],
  [/^https?:\/\/([a-z0-9.-]+\.hrdepartment\.com)\/hrsmart\/ats\/Posting\/view\//i, 'hrsmart'],
  [/^https?:\/\/(www\.rapyd\.net)\/company\/careers\/positions\//i, 'rapyd'],
  [/^https?:\/\/([a-z0-9-]+)\.selfrecruit\.ge\//i, 'selfrecruit'],
  [/^https?:\/\/([a-z0-9_-]+(?:\.[a-z0-9_-]+)*)\.huntflow\.io\/vacancy\//i, 'huntflow'],
  [/^https?:\/\/ohws\.prospective\.ch\/public\/v1\/medium\/([1-9][0-9]{0,9})\/jobs/i, 'prospective'],
  [/^https?:\/\/ats\.talentadore\.com\/positions\/([a-z0-9_-]+)\/json\?v=2/i, 'talentadore'],
  [/^https?:\/\/vouch\.careers\/companies\/([a-z0-9][a-z0-9-]{0,127})(?:\/|[?#]|$)/i, 'vouch'],
  [/^https?:\/\/([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9]))\.talentglade\.com\/(?:apply\/[0-9a-f]{32}|[?#]|$)/i, 'talentglade'],
  [/^https?:\/\/(itechartgroup\.by)\/job-openings\/([a-z0-9-]+)(?:[/?#]|$)/i, 'itechart'],
];
const WORKDAY = /^https?:\/\/([\w-]+)\.(wd\d+)\.myworkdayjobs\.com\/(?:[a-z]{2}-[A-Z]{2}\/)?([\w-]+)/i;
const NOT_A_SLUG = /^(embed|api|www|jobs|careers|app|j|v1|job|search)$/i;

function ismartRecruitBoardFromUrl(url: URL): string | undefined {
  if (url.hostname.toLowerCase() !== 'app.ismartrecruit.com') return undefined;
  const token = url.searchParams.get('tenantId') ?? '';
  if (!token.startsWith('E7p') || !token.endsWith('Q9e')) return undefined;
  try {
    let encoded = token.slice(3, -3).replace(/-/g, '+').replace(/_/g, '/');
    encoded += '='.repeat((4 - encoded.length % 4) % 4);
    const board = Buffer.from(encoded, 'base64').toString('utf8');
    return /^[a-z0-9.-]+_[a-z0-9._-]+$/i.test(board) ? board : undefined;
  } catch {
    return undefined;
  }
}

/** Board of one job link; workday keeps the directory's tenant/wdN/site form. */
export function boardFromJobUrl(rawUrl: string, source?: string, companySlug?: string): FoundBoard | null {
  const workday = WORKDAY.exec(rawUrl);
  if (workday) return { provider: 'workday', slug: `${workday[1]}/${workday[2]}/${workday[3]}`.toLowerCase() };
  try {
    const url = new URL(rawUrl);
    const host = url.hostname.toLowerCase();
    const sourceKey = source?.trim().toLowerCase() ?? '';
    if (host === 'vouch.careers') {
      const match = /^\/companies\/([a-z0-9][a-z0-9-]{0,127})(?:\/|$)/i.exec(url.pathname);
      if (match?.[1]) return { provider: 'vouch', slug: match[1].toLowerCase() };
    }
    if (host.endsWith('.talentglade.com')) {
      const tenant = host.slice(0, -'.talentglade.com'.length);
      if (/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(tenant) && tenant.toLowerCase() !== 'www')
        return { provider: 'talentglade', slug: tenant.toLowerCase() };
    }
    if (host === 'itechartgroup.by' && /^\/job-openings\/[a-z0-9-]+(?:[/?#]|$)/i.test(url.pathname)) {
      return { provider: 'itechart', slug: host };
    }
    if (/^(?:(?:src-fh-)?ats-)?ismartrecruit(?:-|$)/.test(sourceKey)) {
      const board = ismartRecruitBoardFromUrl(url);
      if (board) return { provider: 'ismartrecruit', slug: board };
    }
    const peopleSoft = /^\/psc\/([^/]+)\/([^/]+)\/([^/]+)\/c\/HRS_HRAM_FL\.HRS_CG_SEARCH_FL\.GBL/i.exec(url.pathname);
    if (peopleSoft?.[1] && peopleSoft[2] && peopleSoft[3]) {
      return { provider: 'peoplesoft', slug: `${host}/${peopleSoft[1]}/${peopleSoft[2]}/${peopleSoft[3]}` };
    }
    if (/^(?:(?:src-fh-)?ats-)?inploi(?:-|$)/.test(sourceKey) && companySlug && /^https?:$/.test(url.protocol) && /\/job\//i.test(url.pathname)) {
      return { provider: 'inploi', slug: companySlug.toLowerCase() };
    }
    if (/^(?:(?:src-fh-)?ats-)?northstone(?:-|$)/.test(sourceKey)) {
      const section = url.pathname.split('/').filter(Boolean)[0];
      if (section && /^[a-z0-9-]+$/i.test(section)) return { provider: 'northstone', slug: `${host}/${section}` };
    }
    if (/^(?:(?:src-fh-)?ats-)?intervieweb(?:-|$)/.test(sourceKey)) {
      return { provider: 'intervieweb', slug: host };
    }
    if (/^(?:(?:src-fh-)?ats-)?jibe(?:-|$)/.test(sourceKey)) {
      return { provider: 'jibe', slug: host };
    }
    if (/^(?:(?:src-fh-)?ats-)?softgarden(?:-|$)/.test(sourceKey)) {
      const tenant = host.replace(/\.career\.softgarden\.de$/i, '').replace(/\.softgarden\.io$/i, '');
      if (tenant && !tenant.includes('.')) return { provider: 'softgarden', slug: tenant };
    }
    if (/^(?:(?:src-fh-)?ats-)?factorial(?:-|$)/.test(sourceKey)) {
      return { provider: 'factorial', slug: host };
    }
    if (/^(?:(?:src-fh-)?ats-)?hiringthing(?:-|$)/.test(sourceKey)) {
      return { provider: 'hiringthing', slug: host };
    }
    if (/^(?:(?:src-fh-)?ats-)?radancy(?:-|$)/.test(sourceKey)) {
      return { provider: 'radancy', slug: host };
    }
    if (/^(?:(?:src-fh-)?ats-)?phenom(?:-|$)/.test(sourceKey)) {
      return { provider: 'phenom', slug: host };
    }
    if (/^(?:(?:src-fh-)?ats-)?successfactors(?:-|$)/.test(sourceKey)) {
      return { provider: 'successfactors', slug: host };
    }
    if (/^(?:(?:src-fh-)?ats-)?eightfold(?:-|$)/.test(sourceKey) || host.startsWith('apply.careers.')) {
      const domain = url.searchParams.get('domain')?.trim().toLowerCase() || host.split('.').slice(-2).join('.');
      if (domain && /^[a-z0-9.-]+$/.test(domain)) return { provider: 'eightfold', slug: `${host}/${domain}` };
    }
    if (/^(?:(?:src-fh-)?ats-)?talentsoft(?:-|$)/.test(sourceKey)) {
      return { provider: 'talentsoft', slug: host };
    }
    if (/^(?:(?:src-fh-)?ats-)?digitalrecruiters(?:-|$)/.test(sourceKey)) {
      return { provider: 'digitalrecruiters', slug: host };
    }
    if (host === 'helixjobs.com') {
      const instance = url.searchParams.get('iid') ?? '';
      if (/^[1-9]\d*$/.test(instance)) return { provider: 'helixjobs', slug: instance };
      const posting = /^([1-9]\d*)[Pp]\d+$/.exec(url.searchParams.get('prj') ?? '');
      if (posting?.[1]) return { provider: 'helixjobs', slug: posting[1] };
    }
    if (/^(?:(?:src-fh-)?ats-)?rexx(?:-|$)/.test(sourceKey) || host.endsWith('.rexx-systems.com') || host.endsWith('.rexx-recruitment.com')) {
      if (/-[a-z]{2,3}-j[0-9]+\.html$/i.test(url.pathname)) {
        const parentPath = url.pathname.slice(0, url.pathname.lastIndexOf('/')).replace(/\/$/, '');
        return { provider: 'rexx', slug: host + parentPath };
      }
      if (/\/stellenangebote\.html$/i.test(url.pathname)) {
        return { provider: 'rexx', slug: host + url.pathname.replace(/\/stellenangebote\.html$/i, '') };
      }
    }
    const mokahrPath = url.pathname.split('/').filter(Boolean);
    if ((host === 'app.mokahr.com' || host === 'hire-r1.mokahr.com') && mokahrPath[0]?.toLowerCase() === 'social-recruitment' && mokahrPath[1] && /^[0-9]+$/.test(mokahrPath[2] ?? '')) {
      return { provider: 'mokahr', slug: host + '/' + mokahrPath[1].toLowerCase() + '/' + mokahrPath[2] };
    }
    if (host === 'pulse.tenstreet.com') {
      const companyId = url.searchParams.get('company_id') ?? '';
      if (/^[0-9]+$/.test(companyId)) return { provider: 'tenstreet', slug: companyId };
    }
    if (/^(?:(?:src-fh-)?ats-)?avature(?:-|$)/.test(sourceKey) || host.endsWith('.avature.net')) {
      return { provider: 'avature', slug: host };
    }
    if (/^(?:(?:src-fh-)?ats-)?avature(?:-|$)/.test(sourceKey) || host.endsWith('.avature.net')) {
      return { provider: 'avature', slug: host };
    }
    if (/^(?:(?:src-fh-)?ats-)?bizneo(?:-|$)/.test(sourceKey) || host.endsWith('.bizneo.cloud')) {
      return { provider: 'bizneo', slug: host };
    }
    if (host === 'jobs.bytedance.com' || host.endsWith('.jobs.feishu.cn')) {
      return { provider: 'feishujobs', slug: host };
    }
    if (/^(?:(?:src-fh-)?ats-)?dvinci(?:-|$)/.test(sourceKey) || host.endsWith('.dvinci-hr.com') || host.endsWith('.dvinci-easy.com')) {
      return { provider: 'dvinci', slug: host };
    }
    if (host === 'careers.pageuppeople.com') {
      const institution = url.pathname.split('/').filter(Boolean)[0] ?? '';
      if (/^[0-9]+$/.test(institution)) return { provider: 'pageup', slug: institution };
    }
    if (host === 'jobs.northmemorial.com' && url.pathname.toLowerCase().startsWith('/nmh/en-us/')) {
      return { provider: 'pageup', slug: '1023' };
    }
    const parts = host.split('.');
    const path = url.pathname.split('/').filter(Boolean);
    if (host.endsWith('.keka.com')) {
      return { provider: 'keka', slug: parts[0]! };
    }
    if (host === 'hrmos.co' && path[0]?.toLowerCase() === 'pages' && path[1] && path[2]?.toLowerCase() === 'jobs') {
      return { provider: 'hrmos', slug: path[1].toLowerCase() };
    }
    if (host === 'www.applitrack.com' && path[0] && path[1]?.toLowerCase() === 'onlineapp') {
      return { provider: 'applitrack', slug: path[0].toLowerCase() };
    }
    if (host === 'www.workstream.us' && path[0]?.toLowerCase() === 'j' && /^[a-f0-9]{8}$/i.test(path[1] ?? '')) {
      return { provider: 'workstream', slug: path[1]!.toLowerCase() };
    }
    if (host === 'apply.clearcompany.com' && path[0]) {
      return { provider: 'hrmdirect', slug: decodeURIComponent(path[0]).toLowerCase() };
    }
    if (host.endsWith('.career.softgarden.de')) {
      return { provider: 'softgarden', slug: host.replace(/\.career\.softgarden\.de$/i, '') };
    }
    if (host.endsWith('.softgarden.io')) {
      return { provider: 'softgarden', slug: host.replace(/\.softgarden\.io$/i, '') };
    }
    if (host === 'jobs.gusto.com' && path[0]?.toLowerCase() === 'boards' && path[1]) {
      return { provider: 'gusto', slug: decodeURIComponent(path[1]) };
    }

    if (host.endsWith('.hire.trakstar.com')) {
      return { provider: 'trakstar', slug: host.replace(/\.hire\.trakstar\.com$/i, '') };
    }
    if (host === 'jobs.dayforcehcm.com') {
      const [culture, tenant, site] = path;
      if (tenant && site) return { provider: 'dayforce', slug: `${tenant}/${site}/${culture || 'en-US'}` };
    }
    if (host.endsWith('.zohorecruit.com') || host.endsWith('.zohorecruit.eu')) {
      return { provider: 'zohorecruit', slug: host };
    }
    if (host === 'www.comeet.com' || host === 'comeet.com') {
      if (path[0]?.toLowerCase() === 'jobs' && path[1] && path[2]) {
        return { provider: 'comeet', slug: `${path[1]}/${path[2]}`.toLowerCase() };
      }
    }
    if (host.endsWith('.oraclecloud.com')) {
      const siteIndex = path.findIndex((part) => part.toLowerCase() === 'sites');
      const site = siteIndex >= 0 ? path[siteIndex + 1] : undefined;
      if (site && path.some((part) => part.toLowerCase() === 'candidateexperience')) {
        return { provider: 'oracle', slug: `${host}/${site}` };
      }
    }
    if (host.endsWith('.taleo.net') && path[0]?.toLowerCase() === 'careersection' && path[1]) {
      return { provider: 'taleo', slug: `${host}/${path[1].toLowerCase()}` };
    }
    if (host.endsWith('.pandape.infojobs.com.br')) {
      return { provider: 'pandape', slug: parts[0]! };
    }
    if (host.endsWith('.pandape.computrabajo.com')) {
      return { provider: 'pandapelatam', slug: parts[0]! };
    }
    if (host === 'jobs.gohire.io' && path[0]) {
      return { provider: 'gohire', slug: path[0].toLowerCase() };
    }
    if (host === 'apply.jobappnetwork.com' && path[0]?.toLowerCase() === 'clients' && /^[1-9][0-9]*$/.test(path[1] ?? '')) {
      return { provider: 'jobappnetwork', slug: path[1]! };
    }
    if (host === 'myjobs.adp.com' && path[0]) {
      return { provider: 'adpmyjobs', slug: path[0].toLowerCase() };
    }
    if (host === 'recruitingbypaycor.com' && path[0]?.toLowerCase() === 'career') {
      const clientId = url.searchParams.get('clientId');
      if (clientId && /^[0-9a-f]{32}$/i.test(clientId)) {
        return { provider: 'paycor', slug: clientId.toLowerCase() };
      }
    }
    if (host === 'workforcenow.adp.com') {
      const cid = url.searchParams.get('cid');
      const ccId = url.searchParams.get('ccId');
      if (cid && ccId) return { provider: 'adp', slug: `${cid}:${ccId}`.toLowerCase() };
    }
    const ukgProHost =
      host.endsWith('.ultipro.com') ||
      host.endsWith('.ultipro.ca') ||
      host.endsWith('.ultipro.net');
    if (ukgProHost && path[1]?.toLowerCase() === 'jobboard' && path[0] && path[2]) {
      return { provider: 'ukg', slug: `${host}/${path[0]}/${path[2]}` };
    }
    const readyTenant = /^([a-z0-9._-]+)\.careers$/i.exec(path[1] ?? '')?.[1];
    const readyHost =
      host.endsWith('.saashr.com') ||
      host.endsWith('.entertimeonline.com') ||
      host.endsWith('.yourpayrollhr.com') ||
      host.endsWith('.mykronos.com') ||
      /^secure\.workforceready\.[a-z.]+$/i.test(host);
    if (readyHost && path[0]?.toLowerCase() === 'ta' && readyTenant) {
      return { provider: 'ukgready', slug: `${host}/${readyTenant.toLowerCase()}` };
    }
    if (host.endsWith('.gupy.io') && !['portal', 'www'].includes(parts[0] ?? '')) {
      return { provider: 'gupy', slug: parts[0]! };
    }
    if (host.endsWith('.careerplug.com') && !['www', 'jobs'].includes(parts[0] ?? '')) {
      return { provider: 'careerplug', slug: parts[0]! };
    }
    if (host.endsWith('.applytojob.com') && path[0]?.toLowerCase() === 'apply') {
      return { provider: 'jazzhr', slug: parts[0]! };
    }
    if (host.endsWith('.betterteam.com') && /-[0-9]+$/.test(path[path.length - 1] ?? '')) {
      return { provider: 'betterteam', slug: parts[0]! };
    }
    if (host === 'careers.hireology.com' && path[0]) {
      return { provider: 'hireology', slug: path[0].toLowerCase() };
    }
    if (host === 'ats.rippling.com' && path[0] && path[1] === 'jobs') {
      return { provider: 'rippling', slug: path[0].toLowerCase() };
    }
    if (host.endsWith('.vagas.solides.com.br')) {
      return { provider: 'solides', slug: parts[0]! };
    }
    if ((host === 'careers-page.com' || host === 'www.careers-page.com') && path.length >= 3 && path[1] === 'job') {
      return { provider: 'manatal', slug: path[0]!.toLowerCase() };
    }
  } catch {
    return null;
  }

  for (const [pattern, provider] of JOB_URL_BOARDS) {
    const slug = pattern.exec(rawUrl)?.[1];
    if (slug && !NOT_A_SLUG.test(slug)) return { provider, slug: slug.toLowerCase() };
  }
  return null;
}

/** Distinct boards from the job links, most frequent first. */
export function boardsOfCard(card: FreehireCompanyCard): readonly FoundBoard[] {
  const counts = new Map<string, { board: FoundBoard; n: number }>();
  for (const job of card.jobs) {
    const links = [...new Set([job.resolvedUrl, job.url].filter((link): link is string => Boolean(link)))];
    for (const directUrl of links) {
      const parsed = boardFromJobUrl(directUrl, job.source, job.companySlug ?? card.slug);
      const board = parsed && job.companySlug?.trim().toLowerCase() === card.slug.trim().toLowerCase()
        ? { ...parsed, companyMatched: true }
        : parsed;
      if (!board) continue;
      const id = `${board.provider}:${board.slug}`;
      const previous = counts.get(id);
      const companyMatched = Boolean(board.companyMatched || previous?.board.companyMatched);
      counts.set(id, {
        board: companyMatched ? { ...(previous?.board ?? board), companyMatched: true } : previous?.board ?? board,
        n: (previous?.n ?? 0) + 1,
      });
    }
  }
  return [...counts.values()].sort((a, b) => b.n - a.n).map((c) => c.board);
}

const NOT_A_COMPANY_SITE =
  /(^|\.)(linkedin\.com|facebook\.com|instagram\.com|twitter\.com|x\.com|youtube\.com|t\.me|freehire\.me|indeed\.com|glassdoor\.com|hh\.ru|wellfound\.com|crunchbase\.com|greenhouse\.io|lever\.co|ashbyhq\.com|workable\.com|myworkdayjobs\.com|smartrecruiters\.com|google\.com|wikipedia\.org)$/i;

/** Company homepage origin, or null for anything that is not a public company site. */
export function cleanWebsite(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (!isPublicHost(url) || NOT_A_COMPANY_SITE.test(url.hostname)) return null;
    return `${url.origin}/`;
  } catch {
    return null;
  }
}

export function hostRoot(url: string | null): string {
  if (!url) return '';
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '').split('.').slice(-2).join('.');
  } catch {
    return '';
  }
}

const LEGAL_SUFFIX = /\b(inc|llc|ltd|limited|gmbh|ag|sa|sas|bv|corp|corporation|co|plc|oy|ab|as|srl|spa|pty|group|holdings?)\b\.?/g;

/** Normalized name for matching: «Agoda Company Pte. Ltd.» and «agoda» meet. */
export function nameKey(name: string): string {
  // ASCII names skip the Unicode fold: same key, several times faster on 150K rows.
  const folded = /[^\u0020-\u007e]/.test(name) ? name.normalize('NFKD').replace(/[̀-ͯ]/g, '') : name;
  return folded
    .toLowerCase()
    .replace(/[^a-z0-9а-яё]+/g, ' ')
    .replace(LEGAL_SUFFIX, ' ')
    .trim()
    .replace(/\s+/g, '-');
}

const GENERIC_COMPANY_NAME_KEYS: ReadonlySet<string> = new Set([
  'confidential', 'confidential-company', 'anonymous', 'anonymous-employer', 'private', 'private-company',
  'undisclosed', 'stealth', 'stealth-startup', 'stealth-mode', 'company', 'employer', 'our-client', 'client',
  'unknown', 'n-a', 'na', 'none', 'various', 'multiple', 'remote', 'jobs', 'careers', 'hiring', 'recruiter',
  'recruitment', 'staffing', 'talent', 'hr', 'startup', 'agency', 'freelance', 'self-employed',
  'компания', 'работодатель', 'не-указано', 'конфиденциально', 'кадровое-агентство', 'частный-работодатель',
  'частныи-работодатель', 'частное-лицо', 'анонимный-работодатель', 'анонимныи-работодатель',
]);

export function isGenericCompanyName(name: string): boolean {
  const key = nameKey(name);
  return key.length < 2 || GENERIC_COMPANY_NAME_KEYS.has(key);
}

function isKnownGenericCompanyName(name: string): boolean {
  const key = nameKey(name);
  return Boolean(key) && GENERIC_COMPANY_NAME_KEYS.has(key);
}

export interface DirectoryIndex {
  readonly byKey: Map<string, string>;
  readonly byName: Map<string, string>;
  readonly byDomain: Map<string, string>;
  readonly byBoard: Map<string, string>;
  readonly ambiguousNames: Set<string>;
  readonly ambiguousDomains: Set<string>;
  readonly ambiguousBoards: Set<string>;
  readonly rows: Map<string, { website: string | null; atsProvider: string | null; sourceType: string }>;
}

export function loadDirectoryIndex(database: DatabaseSync): DirectoryIndex {
  const rows = database
    .prepare(
      `SELECT company_key, company_name, website_url, careers_url, ats_provider, ats_slug, source_type FROM company_directory`,
    )
    .all() as unknown as {
    company_key: string;
    company_name: string;
    website_url: string | null;
    careers_url: string | null;
    ats_provider: string | null;
    ats_slug: string | null;
    source_type: string;
  }[];
  const index: DirectoryIndex = {
    byKey: new Map(),
    byName: new Map(),
    byDomain: new Map(),
    byBoard: new Map(),
    ambiguousNames: new Set(),
    ambiguousDomains: new Set(),
    ambiguousBoards: new Set(),
    rows: new Map(),
  };
  for (const row of rows)
    remember(index, row.company_key, row.company_name, row.website_url, row.ats_provider, row.ats_slug, row.source_type);
  // «Другие названия» компании тоже находят её, но ambiguous aliases never select an owner.
  for (const alias of readAliases(database)) {
    const byName = nameKey(alias.alias);
    if (!byName || !index.byKey.has(alias.company_key)) continue;
    const owner = index.byName.get(byName);
    if (owner && owner !== alias.company_key) index.ambiguousNames.add(byName);
    else if (!owner) index.byName.set(byName, alias.company_key);
  }
  return index;
}

function readAliases(database: DatabaseSync): { alias: string; company_key: string }[] {
  try {
    return database.prepare('SELECT alias, company_key FROM company_alias').all() as unknown as { alias: string; company_key: string }[];
  } catch {
    return [];
  }
}

function remember(
  index: DirectoryIndex,
  key: string,
  name: string,
  website: string | null,
  provider: string | null,
  slug: string | null,
  sourceType: string,
): void {
  index.byKey.set(key, key);
  const byName = nameKey(name);
  if (byName) {
    const owner = index.byName.get(byName);
    if (owner && owner !== key) index.ambiguousNames.add(byName);
    else if (!owner) index.byName.set(byName, key);
  }
  const domain = hostRoot(website);
  if (domain) {
    const owner = index.byDomain.get(domain);
    if (owner && owner !== key) index.ambiguousDomains.add(domain);
    else if (!owner) index.byDomain.set(domain, key);
  }
  if (provider && slug) {
    const board = `${provider}:${slug.toLowerCase()}`;
    const owner = index.byBoard.get(board);
    if (owner && owner !== key) index.ambiguousBoards.add(board);
    else if (!owner) index.byBoard.set(board, key);
  }
  index.rows.set(key, { website, atsProvider: provider, sourceType });
}

export function matchCompany(
  index: DirectoryIndex,
  card: FreehireCompanyCard,
  website: string | null,
  boards: readonly FoundBoard[],
): string | undefined {
  for (const board of boards) {
    const key = `${board.provider}:${board.slug.toLowerCase()}`;
    if (index.ambiguousBoards.has(key)) continue;
    const hit = index.byBoard.get(key);
    if (hit) return hit;
  }
  const domain = hostRoot(website);
  const domainHit = domain && !index.ambiguousDomains.has(domain)
    ? index.byDomain.get(domain)
    : undefined;
  const byName = nameKey(card.name);
  const nameHit = byName && !index.ambiguousNames.has(byName)
    ? index.byName.get(byName)
    : undefined;
  const slugKey = nameKey(card.slug);
  return domainHit ?? index.byKey.get(card.slug) ?? (slugKey ? index.byKey.get(slugKey) : undefined) ?? nameHit;
}

export type BoardCheck = (board: FoundBoard) => Promise<number>;

/** Public API job count where the provider has one; boards without it stay unconfirmed. */
export function boardCheck(fetchImpl: typeof fetch): BoardCheck {
  return async (board) =>
    PROVIDER_NAMES.has(board.provider)
      ? boardJobs({ provider: board.provider as DiscoveredProvider, slug: board.slug }, fetchImpl)
      : -1;
}

export interface ImportOutcome {
  readonly companyKey: string;
  readonly isNew: boolean;
  readonly websiteAdded: boolean;
  readonly board: FoundBoard | null;
}

/** All boards that belong to the company and are live, most frequent first. */
async function liveBoards(
  card: FreehireCompanyCard,
  website: string | null,
  boards: readonly FoundBoard[],
  check: BoardCheck,
): Promise<readonly { board: FoundBoard; jobs: number }[]> {
  const hints = [card.name, card.slug, hostRoot(website).split('.')[0] ?? ''].filter(Boolean);
  const live: { board: FoundBoard; jobs: number }[] = [];
  for (const board of boards) {
    if (isAggregator(board.slug)) continue;
    const flat = board.slug.split('/')[0]!.replace(/[^a-z0-9]/g, '');
    if (!boardBelongsToCompany(flat, hints)) continue;
    const jobs = await check(board);
    if (jobs !== -1) live.push({ board, jobs });
  }
  return live;
}

/**
 * Job aggregators publish many employers' jobs on one board (Jobgether had 4 010
 * on lever on 10.11): not a company's own ATS, so neither the board nor the company is kept.
 */
const AGGREGATOR = /jobgether|jobsbridge|worksterjobs|workster-jobs|^jobs-?for-|jooble|remoteok|remotive|talent-?com$|jobleads|jobright|lensa|ziprecruiter|careerbuilder|monster|adzuna|simplyhired|4dayweek|academictransfer/i;

export function isAggregator(nameOrSlug: string): boolean {
  return AGGREGATOR.test(nameOrSlug.toLowerCase().replace(/\s+/g, '-'));
}

/** Aggregator boards already imported from freehire become dormant; returns how many. */
export function disableAggregatorBoards(database: DatabaseSync, now: Date): number {
  const rows = database
    .prepare(
      `SELECT company_key, company_name, ats_slug FROM company_directory
        WHERE status = 'active' AND json_extract(evidence, '$.freehire') IS NOT NULL AND ats_slug IS NOT NULL`,
    )
    .all() as unknown as { company_key: string; company_name: string; ats_slug: string }[];
  const keys = rows.filter((r) => isAggregator(r.company_name) || isAggregator(r.ats_slug) || isAggregator(r.company_key)).map((r) => r.company_key);
  const update = database.prepare(
    `UPDATE company_directory SET status = 'dormant', updated_at = ?,
       evidence = json_patch(COALESCE(evidence, '{}'), '{"dormant":{"value":"aggregator","how":"B641 job aggregator board, not an employer"}}')
     WHERE company_key = ?`,
  );
  for (const key of keys) update.run(now.toISOString(), key);
  return keys.length;
}

/** «jobs.compassgroupcareers.com», «jpmc-dev9-fa-oraclecloud-com-cx»: a job host, not a company. */
const HOST_LIKE = /\.(com|net|org|io)(\.|$)|oraclecloud|jibeapply|jobline/i;

/** Writes one freehire company: insert when new, else fill only empty fields. */
export interface CandidateSourceImportOutcome {
  readonly companyKey: string;
  readonly isNew: boolean;
  readonly boardCount: number;
  readonly siteAdded: boolean;
  readonly profileAdded: boolean;
}

export interface CandidateSourceImportSkipped {
  readonly skipped: true;
  readonly reason: 'ambiguous_identity';
}

export type UnverifiedCandidateImportOutcome = 'added' | 'matched' | 'ambiguous' | 'not_eligible';

/**
 * Reconciles a stored FreeHire company page without issuing another network request.
 * Only provider URLs that map to a board and pass the company-name check become ATS
 * placements. Career-page, website and LinkedIn observations stay in their own fields
 * so the existing site and LinkedIn resolvers can continue the verification.
 */
export function importFreehireCandidate(
  database: DatabaseSync,
  index: DirectoryIndex,
  card: FreehireCompanyCard & { readonly linkedin?: string | null },
  careersUrl: string | null,
  fetchedAt: string,
  now: Date,
): CandidateSourceImportOutcome | CandidateSourceImportSkipped | null {
  const name = card.name.trim();
  if (
    name.length < 2 ||
    name.length > 160 ||
    HOST_LIKE.test(name) ||
    HOST_LIKE.test(card.slug.replace(/-/g, '.')) ||
    isAggregator(name) ||
    isAggregator(card.slug)
  ) return null;

  const website = cleanWebsite(card.website);
  const careerPage = cleanCandidateCareersUrl(careersUrl);
  const linkedinUrl = cleanCandidateLinkedinUrl(card.linkedin ?? null);
  const hints = [name, card.slug, hostRoot(website).split('.')[0] ?? ''].filter(Boolean);
  const boards = boardsOfCard(card)
    .filter((board) => board.companyMatched || boardBelongsToCompany(board.slug, hints));

  if (!website && !careerPage && !linkedinUrl && boards.length === 0) return null;

  const existing = matchCompany(index, card, website, boards);
  const domain = hostRoot(website);
  const candidateNameKey = nameKey(name);
  const ambiguousIdentity = !existing && (
    (domain !== '' && index.ambiguousDomains.has(domain)) ||
    (candidateNameKey !== '' && index.ambiguousNames.has(candidateNameKey)) ||
    boards.some((board) => index.ambiguousBoards.has(`${board.provider}:${board.slug.toLowerCase()}`))
  );
  if (ambiguousIdentity) return { skipped: true, reason: 'ambiguous_identity' };
  const stamp = now.toISOString();
  const firstBoard = boards[0] ?? null;
  const sourceType = firstBoard
    ? 'ats_direct'
    : careerPage
      ? 'corporate_portal'
      : linkedinUrl
        ? 'linkedin_guest'
        : 'corporate_portal';
  const evidence = JSON.stringify({
    freehire: { value: card.slug, how: 'freehire company page source candidate' },
    freehireCandidate: {
      value: card.slug,
      how: 'FreeHire company page observation',
      fetchedAt,
      sourceStatus: 'verified',
      boards: boards.map(({ provider, slug }) => ({ provider, slug })),
      ...(careerPage ? { careersUrl: careerPage } : {}),
      ...(website ? { websiteUrl: website } : {}),
      ...(linkedinUrl ? { linkedinUrl } : {}),
    },
  });

  if (!existing) {
    const base = nameKey(card.slug) || nameKey(name) || 'freehire-company';
    let key = base;
    let suffix = 0;
    while (index.byKey.has(key)) {
      suffix += 1;
      key = `${base}-fh${suffix > 1 ? `-${suffix}` : ''}`;
    }
    const result = database.prepare(
      `INSERT INTO company_directory
         (company_key, company_name, website_url, careers_url, linkedin_url, source_type,
          ats_provider, ats_slug, status, created_at, updated_at, evidence)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)
       ON CONFLICT(company_key) DO NOTHING`,
    ).run(
      key,
      name,
      website,
      careerPage,
      linkedinUrl,
      sourceType,
      firstBoard?.provider ?? null,
      firstBoard?.slug ?? null,
      stamp,
      stamp,
      evidence,
    );
    if (Number(result.changes) !== 1) return null;
    remember(index, key, name, website, firstBoard?.provider ?? null, firstBoard?.slug ?? null, sourceType);
    recordCompanyPlacements(
      database,
      key,
      {
        boards: boards.map((board) => board.provider === 'prospective' && careerPage ? { ...board, publicUrl: careerPage } : board),
        siteUrl: careerPage,
        discoveredBy: 'freehire',
      },
      now.getTime(),
    );
    return {
      companyKey: key,
      isNew: true,
      boardCount: boards.length,
      siteAdded: Boolean(careerPage),
      profileAdded: Boolean(website || linkedinUrl),
    };
  }

  const before = database.prepare(
    `SELECT website_url, careers_url, linkedin_url, ats_provider, ats_slug, source_type, status, evidence
       FROM company_directory WHERE company_key = ?`,
  ).get(existing) as {
    website_url: string | null;
    careers_url: string | null;
    linkedin_url: string | null;
    ats_provider: string | null;
    ats_slug: string | null;
    source_type: string | null;
    status: string;
    evidence: string | null;
  } | undefined;
  if (!before) return null;
  let pendingCandidatePromotion = false;
  if (before.status === 'dormant' && before.source_type === 'freehire_candidate' && before.evidence) {
    try {
      const evidenceValue = JSON.parse(before.evidence) as {
        freehireCandidate?: { value?: unknown; sourceStatus?: unknown };
      };
      pendingCandidatePromotion =
        evidenceValue.freehireCandidate?.value === card.slug &&
        evidenceValue.freehireCandidate?.sourceStatus === 'unverified';
    } catch { /* malformed provenance cannot authorize promotion */ }
  }
  if (before.status !== 'active' && !pendingCandidatePromotion) return null;

  const boardAdded = Boolean(firstBoard && !before.ats_provider);
  const siteAdded = Boolean(careerPage && !before.careers_url);
  const profileAdded = Boolean((website && !before.website_url) || (linkedinUrl && !before.linkedin_url));
  const nextSourceType = pendingCandidatePromotion
    ? sourceType
    : boardAdded
      ? 'ats_direct'
      : siteAdded && before.source_type === 'linkedin_guest'
        ? 'corporate_portal'
        : !before.source_type && linkedinUrl
          ? 'linkedin_guest'
          : null;

  const updated = database.prepare(
    `UPDATE company_directory SET
       website_url = COALESCE(website_url, ?),
       careers_url = COALESCE(careers_url, ?),
       linkedin_url = COALESCE(linkedin_url, ?),
       ats_slug = CASE
         WHEN ats_provider IS NULL OR ats_provider = ? THEN COALESCE(ats_slug, ?)
         ELSE ats_slug
       END,
       ats_provider = COALESCE(ats_provider, ?),
       source_type = CASE
         WHEN ? IS NOT NULL AND COALESCE(source_type, '') <> 'ats_direct' THEN ?
         ELSE source_type
       END,
       status = CASE WHEN ? = 1 THEN 'active' ELSE status END,
       evidence = json_patch(CASE WHEN json_valid(evidence) THEN evidence ELSE '{}' END, ?),
       updated_at = ?
     WHERE company_key = ? AND (
       status = 'active' OR (
         ? = 1 AND status = 'dormant' AND source_type = 'freehire_candidate'
         AND json_extract(evidence, '$.freehireCandidate.value') = ?
         AND json_extract(evidence, '$.freehireCandidate.sourceStatus') = 'unverified'
       )
     )`,
  ).run(
    website,
    careerPage,
    linkedinUrl,
    firstBoard?.provider ?? null,
    firstBoard?.slug ?? null,
    firstBoard?.provider ?? null,
    nextSourceType,
    nextSourceType,
    Number(pendingCandidatePromotion),
    evidence,
    stamp,
    existing,
    Number(pendingCandidatePromotion),
    card.slug,
  );
  if (pendingCandidatePromotion && Number(updated.changes) !== 1) return null;
  recordCompanyPlacements(
    database,
    existing,
    {
      boards: boards.map((board) => board.provider === 'prospective' && careerPage ? { ...board, publicUrl: careerPage } : board),
      siteUrl: careerPage,
      discoveredBy: 'freehire',
    },
    now.getTime(),
  );
  remember(
    index,
    existing,
    name,
    before.website_url ?? website,
    before.ats_provider ?? firstBoard?.provider ?? null,
    before.ats_provider ? null : firstBoard?.slug ?? null,
    nextSourceType ?? before.source_type ?? sourceType,
  );
  return {
    companyKey: existing,
    isNew: false,
    boardCount: boards.length,
    siteAdded,
    profileAdded,
  };
}

/**
 * Keeps a plausible FreeHire company page that has no verified employer source
 * as dormant directory inventory. It cannot enter vacancy polling until a later
 * reconciliation supplies a website, careers page, LinkedIn company URL, or ATS.
 */
export function importUnverifiedFreehireCandidate(
  database: DatabaseSync,
  index: DirectoryIndex,
  card: FreehireCompanyCard & { readonly linkedin?: string | null },
  careersUrl: string | null,
  fetchedAt: string,
  now: Date,
  insert?: Pick<StatementSync, 'run'>,
): UnverifiedCandidateImportOutcome {
  const name = card.name.trim();
  if (
    name.length < 2 || name.length > 160 || isKnownGenericCompanyName(name) || !/[\p{L}\p{N}]/u.test(name) || HOST_LIKE.test(name) ||
    HOST_LIKE.test(card.slug.replace(/-/g, '.')) || isAggregator(name) || isAggregator(card.slug) ||
    publicEmployerName(name) === PRIVATE_EMPLOYER
  ) return 'not_eligible';

  const website = cleanWebsite(card.website);
  const careerPage = cleanCandidateCareersUrl(careersUrl);
  const linkedinUrl = cleanCandidateLinkedinUrl(card.linkedin ?? null);
  const hints = [name, card.slug, hostRoot(website).split('.')[0] ?? ''].filter(Boolean);
  const boards = boardsOfCard(card)
    .filter((board) => board.companyMatched || boardBelongsToCompany(board.slug, hints));
  if (website || careerPage || linkedinUrl || boards.length > 0) return 'not_eligible';

  const candidateNameKey = nameKey(name);
  const slugKey = nameKey(card.slug);
  if (!slugKey || isGenericCompanyName(card.slug)) return 'not_eligible';
  if (index.ambiguousNames.has(candidateNameKey)) return 'ambiguous';
  if (index.byKey.has(card.slug) || index.byKey.has(slugKey) || index.byName.has(candidateNameKey)) return 'matched';

  const base = slugKey || candidateNameKey;
  let key = base;
  let suffix = 0;
  while (index.byKey.has(key)) {
    suffix += 1;
    key = `${base}-fh${suffix > 1 ? `-${suffix}` : ''}`;
  }
  const stamp = now.toISOString();
  const evidence = JSON.stringify({
    freehireCandidate: {
      value: card.slug,
      how: 'FreeHire company page listing; no direct employer vacancy source verified',
      fetchedAt,
      sourceStatus: 'unverified',
    },
  });
  const result = (insert ?? database.prepare(`INSERT INTO company_directory
      (company_key, company_name, source_type, status, created_at, updated_at, evidence)
    VALUES (?, ?, 'freehire_candidate', 'dormant', ?, ?, ?)
    ON CONFLICT(company_key) DO NOTHING`)).run(key, name, stamp, stamp, evidence);
  if (Number(result.changes) !== 1) return 'not_eligible';
  remember(index, key, name, null, null, null, 'freehire_candidate');
  return 'added';
}

function cleanCandidateCareersUrl(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if ((url.protocol !== 'https:' && url.protocol !== 'http:') || !cleanWebsite(url.origin)) return null;
    const pathname = url.pathname.endsWith('/') && url.pathname !== '/' ? url.pathname.slice(0, -1) : url.pathname;
    return `${url.origin}${pathname}`;
  } catch {
    return null;
  }
}

function cleanCandidateLinkedinUrl(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    const path = url.pathname.split('/').filter(Boolean);
    if (
      !['linkedin.com', 'www.linkedin.com'].includes(url.hostname.toLowerCase()) ||
      path.length !== 2 ||
      path[0]?.toLowerCase() !== 'company'
    ) return null;
    const slug = decodeURIComponent(path[1] ?? '');
    if (!slug) return null;
    return `https://www.linkedin.com/company/${encodeURIComponent(slug).toLowerCase()}`;
  } catch {
    return null;
  }
}

export async function importCompany(
  database: DatabaseSync,
  index: DirectoryIndex,
  card: FreehireCompanyCard,
  check: BoardCheck,
  now: Date,
): Promise<ImportOutcome | null> {
  const name = card.name.trim();
  if (name.length < 2 || name.length > 160 || HOST_LIKE.test(name) || HOST_LIKE.test(card.slug.replace(/-/g, '.')) || isAggregator(name) || isAggregator(card.slug)) return null;
  const website = cleanWebsite(card.website);
  const boards = boardsOfCard(card);
  const day = now.toISOString().slice(0, 10);
  const live = await liveBoards(card, website, boards, check);
  const picked = live[0] ?? null;
  const evidence: Record<string, unknown> = { freehire: { value: card.slug, how: `freehire.me API on ${day}` } };
  if (website) evidence.websiteUrl = { value: website, how: 'freehire company_info.website' };
  if (picked)
    evidence.ats = {
      value: `${picked.board.provider}:${picked.board.slug}`,
      how: `freehire job link; provider API returned ${picked.jobs} open postings on ${day}`,
      confirmed: true,
      openJobs: picked.jobs,
    };
  const existing = matchCompany(index, card, website, boards);
  const stamp = now.toISOString();
  if (!existing) {
    const key = index.byKey.has(card.slug) ? `${card.slug}-freehire` : card.slug;
    const sourceType = picked ? 'ats_direct' : website ? 'corporate_portal' : 'linkedin_guest';
    database
      .prepare(
        `INSERT INTO company_directory (company_key, company_name, website_url, source_type, ats_provider, ats_slug,
           status, created_at, updated_at, evidence) VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)
         ON CONFLICT(company_key) DO NOTHING`,
      )
      .run(key, name, website, sourceType, picked?.board.provider ?? null, picked?.board.slug ?? null, stamp, stamp, JSON.stringify(evidence));
    remember(index, key, name, website, picked?.board.provider ?? null, picked?.board.slug ?? null, sourceType);
    recordFreehirePlacements(database, key, live, website, now);
    return { companyKey: key, isNew: true, websiteAdded: Boolean(website), board: picked?.board ?? null };
  }
  recordFreehirePlacements(database, existing, live, website, now);
  return updateExisting(database, index, existing, name, website, picked?.board ?? null, evidence, stamp);
}

/** B643-4: every live board and the site go to `company_placement`, not only the first one. */
function recordFreehirePlacements(
  database: DatabaseSync,
  companyKey: string,
  live: readonly { board: FoundBoard }[],
  website: string | null,
  now: Date,
): void {
  recordCompanyPlacements(database, companyKey, { boards: live.map(({ board }) => board), siteUrl: website, discoveredBy: 'freehire' }, now.getTime());
}

function updateExisting(
  database: DatabaseSync,
  index: DirectoryIndex,
  existing: string,
  name: string,
  website: string | null,
  pickedBoard: FoundBoard | null,
  evidence: Record<string, unknown>,
  stamp: string,
): ImportOutcome {
  const row = index.rows.get(existing);
  const websiteAdded = Boolean(website && !row?.website);
  const boardAdded = Boolean(pickedBoard && !row?.atsProvider);
  const sourceType = boardAdded ? 'ats_direct' : websiteAdded && row?.sourceType === 'linkedin_guest' ? 'corporate_portal' : null;
  database
    .prepare(
      `UPDATE company_directory SET
         website_url = COALESCE(website_url, ?),
         ats_slug = CASE WHEN ats_provider IS NULL AND ? IS NOT NULL THEN ? ELSE ats_slug END,
         ats_provider = COALESCE(ats_provider, ?),
         source_type = CASE WHEN ? IS NOT NULL AND source_type <> 'ats_direct' THEN ? ELSE source_type END,
         evidence = json_patch(COALESCE(evidence, '{}'), ?),
         updated_at = ?
       WHERE company_key = ?`,
    )
    .run(
      websiteAdded ? website : null,
      boardAdded ? pickedBoard!.slug : null,
      boardAdded ? pickedBoard!.slug : null,
      boardAdded ? pickedBoard!.provider : null,
      sourceType,
      sourceType,
      JSON.stringify({
        freehire: evidence.freehire,
        freehireCandidate: evidence.freehireCandidate,
        ...(websiteAdded ? { websiteUrl: evidence.websiteUrl } : {}),
        ...(boardAdded ? { ats: evidence.ats } : {}),
      }),
      stamp,
      existing,
    );
  if (websiteAdded || boardAdded)
    remember(index, existing, name, row?.website ?? website, row?.atsProvider ?? pickedBoard?.provider ?? null, boardAdded ? pickedBoard!.slug : null, sourceType ?? row?.sourceType ?? '');
  return { companyKey: existing, isNew: false, websiteAdded, board: boardAdded ? pickedBoard! : null };
}
