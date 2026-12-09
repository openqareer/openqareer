import { leverSalaryPeriod, recruiteeSalaryPeriod } from '../../shared/vacancySalaryPeriod';
import type { UnifiedVacancy } from '../domain/unifiedVacancy';
import { htmlToFeedText } from '../connectors/feedText';
import {
  asArray,
  buildJsonVacancy,
  firstOf,
  fromEpochMilliseconds,
  fromIso,
  fromLooseDate,
  isUsableVacancy,
  listOf,
  record,
  text,
  UNREADABLE,
  type JsonAdapterContext,
  type JsonRecord,
} from './jsonVacancyRecord';
import {
  JOIN_PAGE_SIZE,
  PAYCOM_PORTAL_BASE,
  PAYLOCITY_BASE,
  readJoin,
  readPaycom,
  readPaylocity,
} from './atsListingReaders';
import { EXTERNAL_ATS_PROVIDERS } from './atsBoardExternalProviders';
import {
  readAvatureBoard,
  readGemBoard,
  readMokaHRBoard,
  readRipplingBoard,
} from './atsBoardExtendedReaders';

/* eslint-disable max-lines, max-lines-per-function -- Keep the exhaustive provider contract and its matching parsers together; each reader has an explicit source/page cap. */

/**
 * Текст Lever лежит в трёх местах: вступление, списки («Requirements»,
 * «Responsibilities» — HTML) и заключение. Раньше бралось только вступление,
 * и требования терялись (B535).
 */
function leverText(job: JsonRecord): string {
  const lists = (asArray(job.lists) ?? []).map((item) => {
    const list = record(item);
    const body = htmlToFeedText(text(list.content)).trim();
    return body ? [text(list.text).trim(), body].filter(Boolean).join('\n') : '';
  });
  const parts = [
    text(job.descriptionPlain) || htmlToFeedText(text(job.description)),
    ...lists,
    text(job.additionalPlain) || htmlToFeedText(text(job.additional)),
  ]
    .map((part) => part.trim())
    .filter(Boolean);
  return parts.length ? parts.join('\n\n') : text(job.text);
}

/**
 * B202 — вакансии прямо с карьерной доски работодателя.
 *
 * Это не шесть новых площадок, а одно семейство: у каждого провайдера один
 * адрес с подстановкой доски компании, поэтому источник называется
 * `ats-<провайдер>-<доска>`, а разбор выбирается по провайдеру. Адреса и формы
 * записей замерены живьём 2026-09-05 с маршрута eu-prod — таблица в тикете
 * B202; ничего здесь не перенесено из памяти агента.
 *
 * Вакансия с такой доски доверенная по построению: работодатель известен, ссылка
 * ведёт к нему, дата настоящая (опорный класс доверия из B200).
 */
export type AtsProvider =
  | 'greenhouse'
  | 'cleverstaff'
  | 'gr8people'
  | 'greythr'
  | 'lever'
  | 'ashby'
  | 'ashbygraphql'
  | 'avature'
  | 'eightfold'
  | 'feishujobs'
  | 'workable'
  | 'workablemarketplace'
  | 'recruitee'
  | 'smartrecruiters'
  | 'breezy'
  | 'bizneo'
  | 'gethired'
  | 'coveto'
  | 'digitalrecruiters'
  | 'herp'
  | 'helixjobs'
  | 'rexx'
  | 'inhire'
  | 'icims'
  | 'jobvite'
  | 'oracle'
  | 'successfactors'
  | 'dayforce'
  | 'darwinbox'
  | 'dvinci'
  | 'comeet'
  | 'zohorecruit'
  | 'hiringthing'
  | 'hibob'
  | 'factorial'
  | 'freshteam'
  | 'talentsoft'
  | 'bullhorn'
  | 'careerspage'
  | 'hrmanager'
  | 'hroffice'
  | 'higherme'
  | 'friendwork'
  | 'hurma'
  | 'kenjo'
  | 'polymer'
  | 'recruitify'
  | 'werecruit'
  | 'senior'
  | 'loxo'
  | 'trinethire'
  | 'luxoft'
  | 'hcshiring'
  | 'meincheckin'
  | 'spark'
  | 'umantis'
  | 'cvwarehouse'
  | 'potok'
  | 'idealtraits'
  | 'recrutei'
  | 'epreselec'
  | 'njoyn'
  | 'brassring'
  | 'erecruiter'
  | 'velorahr'
  | 'hiringroom'
  | 'harri'
  | 'hirehive'
  | 'likeit'
  | 'livehire'
  | 'jobspage'
  | 'easycruit'
  | 'dover'
  | 'enlizt'
  | 'eploy'
  | 'opencats'
  | 'briefhq'
  | 'beesite'
  | 'catchtalents'
  | 'catsone'
  | 'odoo'
  | 'neogov'
  | 'paradox'
  | 'onlyfy'
  | 'talentclue'
  | 'talentstorm'
  | 'talenthr'
  | 'vention'
  | 'compleo'
  | 'earcu'
  | 'epam'
  | 'wpyoast'
  | 'viterbit'
  | 'talentbrew'
  | 'gusto'
  | 'paycor'
  | 'taleo'
  | 'taleobe'
  | 'tenstreet'
  | 'traffit'
  | 'phenom'
  | 'cornerstone'
  | 'hrmdirect'
  | 'hrmos'
  | 'radancy'
  | 'pandape'
  | 'pandapelatam'
  | 'applitrack'
  | 'applicantstack'
  | 'workstream'
  | 'softgarden'
  | 'trakstar'
  | 'concludis'
  | 'clinch'
  | 'careerplug'
  | 'jazzhr'
  | 'betterteam'
  | 'ukg'
  | 'ukgready'
  | 'isolvedhire'
  | 'applicantpro'
  | 'adp'
  | 'adpmyjobs'
  | 'jibe'
  | 'gohire'
  | 'recruiterflow'
  | 'jobappnetwork'
  | 'keka'
  | 'pinpoint'
  | 'personio'
  | 'pyjamahr'
  | 'talentlyft'
  | 'emply'
  | 'employmenthero'
  | 'firefish'
  | 'appone'
  | 'flatchr'
  | 'beehire'
  | 'jobscore'
  | 'quickin'
  | 'gem'
  | 'homerun'
  | 'peopleforce'
  | 'bamboohr'
  | 'teamtailor'
  | 'paylocity'
  | 'join'
  | 'manatal'
  | 'mokahr'
  | 'pageup'
  | 'hireology'
  | 'rippling'
  | 'gupy'
  | 'solides'
  | 'paycom'
  | 'geekhunter'
  | 'mindsight'
  | 'speedrun'
  | 'seamlesshiring'
  | 'recruiter_co_kr'
  | 'deel'
  | 'hirebridge'
  | 'hireclick'
  | 'oorwin'
  | 'humanbit'
  | 'scalis'
  | 'hrsmart'
  | 'ismartrecruit'
  | 'northstone'
  | 'rapyd'
  | 'selfrecruit'
  | 'huntflow'
  | 'intervieweb'
  | 'inploi'
  | 'prospective'
  | 'peoplesoft'
  | 'recruitingsolutions'
  | 'talentadore'
  | 'vouch'
  | 'talentglade'
  | 'itechart'
  | 'apploi';

/**
 * Что площадка разрешила словами в своём `robots.txt` на 2026-09-05. Запрет —
 * такой же замер, как и ответ ленты, и он обязан жить в коде, а не в памяти
 * агента: SmartRecruiters отдаёт 4811 вакансий Bosch и при этом запрещает обход
 * всем, кроме `LinkedInBot`.
 */
export type AtsCrawlPermission = 'allowed' | 'robots_forbidden' | 'unknown';

export interface AtsProviderContract {
  readonly provider: AtsProvider;
  readonly name: string;
  /** Адрес ленты доски. Подставляется слаг компании у этого провайдера. */
  readonly endpoint: (board: string) => string;
  /** Публичная страница доски — её видит кандидат, не сервер. */
  readonly boardUrl: (board: string) => string;
  readonly crawlPermission: AtsCrawlPermission;
  /** New or changed routes remain out of polling until the exact endpoint has been probed. */
  readonly adapterReadiness?: 'validated' | 'pending';
  /** Exact boards that failed ownership or route checks; other boards can remain eligible. */
  readonly blockedBoards?: Readonly<Record<string, string>>;
  readonly robotsNote: string;
  readonly measuredAt: string;
  /** Slower public boards can declare a lower polling rate than the default. */
  readonly refreshIntervalMinutes?: number;
  /** Public APIs with per-posting detail calls can bound each source pass. */
  readonly maxDetailRequestsPerSync?: number;
  /** Minimum gap between all requests to this provider host in this process. */
  readonly minRequestIntervalMs?: number;
}

export const MOKAHR_ROBOTS_DISALLOWED_BOARDS: ReadonlySet<string> = new Set([
  'lingjuninvest/46355',
  'shopee/74378',
  'tec-do/46639',
]);
const CORE_ATS_PROVIDERS: readonly AtsProviderContract[] = [
  {
    provider: 'ashbygraphql',
    name: 'Ashby GraphQL',
    endpoint: (_board) => 'https://jobs.ashbyhq.com/api/non-user-graphql?op=ApiJobBoardWithTeams',
    boardUrl: (board) => 'https://jobs.ashbyhq.com/' + encodeURIComponent(board),
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public embed GraphQL fallback is used only when Ashby Posting API is disabled (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'cleverstaff',
    name: 'CleverStaff',
    endpoint: (board) => 'https://cleverstaff.net/hr/public/getAllOpenVacancy?alias=' + encodeURIComponent(board),
    boardUrl: (_board) => 'https://cleverstaff.net/',
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public keyless per-tenant API returns full open posting descriptions (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'gr8people',
    name: 'gr8people',
    endpoint: (board) => 'https://' + board + '/jobs',
    boardUrl: (board) => 'https://' + board + '/jobs',
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public tenant Next.js page exposes a short-lived anonymous token for the public GraphQL careers search (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'greythr',
    name: 'greytHR Hire',
    endpoint: (board) => 'https://' + board + '/hire/api/career/published_jobs/',
    boardUrl: (board) => 'https://' + board + '/hire/jobs/',
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public tenant POST endpoint returns the full published job array with descriptions (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'greenhouse',
    name: 'Greenhouse',
    // `content=true` — иначе лента отдаёт вакансии вовсе без текста: карточка
    // выходит с одним названием, а сопоставлять требования не с чем. Замер:
    // `stripe` — 384 343 б без текста и 1 751 831 б с текстом (2026-09-05).
    endpoint: (board) => `https://boards-api.greenhouse.io/v1/boards/${board}/jobs?content=true`,
    boardUrl: (board) => `https://boards.greenhouse.io/${board}`,
    crawlPermission: 'allowed',
    robotsNote: 'Disallow только /embed/ — лента разрешена (замер 2026-09-05)',
    measuredAt: '2026-09-05',
  },
  {
    provider: 'lever',
    name: 'Lever',
    endpoint: (board) =>
      board.startsWith('eu-') || board.startsWith('eu/')
        ? `https://api.eu.lever.co/v0/postings/${board.slice(3)}?mode=json`
        : `https://api.lever.co/v0/postings/${board}?mode=json`,
    boardUrl: (board) =>
      board.startsWith('eu-') || board.startsWith('eu/')
        ? `https://jobs.eu.lever.co/${board.slice(3)}`
        : `https://jobs.lever.co/${board}`,
    crawlPermission: 'allowed',
    robotsNote: 'Allow: / при Crawl-delay: 1 (замер 2026-09-05)',
    measuredAt: '2026-09-05',
  },
  {
    provider: 'ashby',
    name: 'Ashby',
    endpoint: (board) => `https://api.ashbyhq.com/posting-api/job-board/${board}`,
    boardUrl: (board) => `https://jobs.ashbyhq.com/${board}`,
    crawlPermission: 'allowed',
    robotsNote: 'robots.txt отвечает Unauthorized — запрета словами нет (замер 2026-09-05)',
    measuredAt: '2026-09-05',
  },
  {
    provider: 'digitalrecruiters',
    name: 'Cegid DigitalRecruiters',
    endpoint: (board) => `https://api.digitalrecruiters.com/careers/v1/careers-sites/${encodeURIComponent(board)}`,
    boardUrl: (board) => `https://${board}`,
    crawlPermission: 'allowed',
    robotsNote: 'API host robots.txt returns HTTP 404; only the public API is read, not career-site pages (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'herp',
    name: 'HERP',
    endpoint: (board) => `https://herp.careers/v1/${encodeURIComponent(board)}`,
    boardUrl: (board) => `https://herp.careers/v1/${encodeURIComponent(board)}`,
    crawlPermission: 'allowed',
    robotsNote: 'robots.txt allows /v1 boards and disallows /apply and /ref (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'helixjobs',
    name: 'Helixjobs',
    endpoint: (board) => `https://helixjobs.com/_/joblist?iid=${encodeURIComponent(board)}&page=1`,
    boardUrl: (board) => `https://helixjobs.com/_/joblist?iid=${encodeURIComponent(board)}&page=1`,
    crawlPermission: 'allowed',
    robotsNote: 'robots.txt User-agent: * Allow: / (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'rexx',
    name: 'rexx systems',
    endpoint: (board) => `https://${board}/stellenangebote.html?all=1&mode=list&start=0`,
    boardUrl: (board) => `https://${board}/`,
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public REXX board pages; tenant host and path come from the verified posting URL (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },

  {
    provider: 'feishujobs',
    name: 'Feishu Hire',
    endpoint: (board) => `https://${encodeURIComponent(board)}/api/v1/config/job/filters/2`,
    boardUrl: (board) => `https://${encodeURIComponent(board)}/`,
    crawlPermission: 'allowed',
    robotsNote: 'robots.txt allows the public /experienced and /campus paths; JSON search API is not disallowed (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'eightfold',
    name: 'Eightfold',
    endpoint: (board) => {
      const [host, domain] = board.split('/');
      const params = new URLSearchParams({ domain: domain ?? '', query: '', start: '0', num: '10', sort_by: 'relevance' });
      return `https://${host}/api/pcsx/search?${params.toString()}`;
    },
    boardUrl: (board) => `https://${board.split('/')[0]}/careers`,
    crawlPermission: 'allowed',
    robotsNote: 'robots.txt explicitly allows /api/pcsx and /api/apply (checked 2026-12-05)',
    measuredAt: '2026-12-05',
  },
  {
    provider: 'freshteam',
    name: 'Freshteam',
    endpoint: (board) => `https://${encodeURIComponent(board)}.freshteam.com/jobs?page=1`,
    boardUrl: (board) => `https://${encodeURIComponent(board)}.freshteam.com/jobs`,
    crawlPermission: 'allowed',
    robotsNote: 'robots.txt User-agent * allows /jobs and its deeper paths; detail pages are under /jobs (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },

  {
    provider: 'talentsoft',
    name: 'Cegid Talentsoft',
    endpoint: (board) => `https://${board}/offre-de-emploi/liste-toutes-offres.aspx?all=1&mode=list&page=1`,
    boardUrl: (board) => `https://${board}/offre-de-emploi/liste-toutes-offres.aspx?all=1&mode=list&page=1`,
    crawlPermission: 'allowed',
    robotsNote: 'robots.txt empty on FreeHire-verified adsn-career.talent-soft.com sample (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'taleobe',
    name: 'Oracle Taleo Business Edition',
    endpoint: (board) => {
      const [org = '', cws = ''] = board.split(':');
      const feed = 'https://tbe.taleo.net/ats/servlet/Rss?' + new URLSearchParams({ org, cws }).toString();
      return 'https://tbe.taleo.net/dispatcher/servlet/DispatcherServlet?' + new URLSearchParams({ org, act: 'redirectOrg', redirectUrl: feed }).toString();
    },
    boardUrl: (board) => 'https://tbe.taleo.net/ats/servlet/Rss?' + new URLSearchParams({ org: board.split(':')[0] ?? '', cws: board.split(':')[1] ?? '' }).toString(),
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public unpaginated RSS feed carries the complete career-site inventory and inline taleo:html-description (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'tenstreet',
    name: 'Tenstreet',
    endpoint: (board) => `https://pulse.tenstreet.com/share_app_index.php?company_id=${encodeURIComponent(board)}`,
    boardUrl: (board) => `https://pulse.tenstreet.com/share_app_index.php?company_id=${encodeURIComponent(board)}`,
    crawlPermission: 'allowed',
    robotsNote: 'robots.txt returns HTTP 404; public Pulse listing and posting pages are used (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },

  {
    provider: 'hibob',
    name: 'HiBob',
    endpoint: (board) => `https://${encodeURIComponent(board)}.careers.hibob.com/api/job-ad`,
    boardUrl: (board) => `https://${encodeURIComponent(board)}.careers.hibob.com/jobs`,
    crawlPermission: 'allowed',
    robotsNote: 'Public tenant job-ad API requires the matching careers Referer; sample robots.txt returned HTML without rules (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'traffit',
    name: 'Traffit',
    endpoint: (board) => `https://${encodeURIComponent(board)}.traffit.com/public/an/list/?limit=100&offset=0`,
    boardUrl: (board) => `https://${encodeURIComponent(board)}.traffit.com/jobs`,
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public paginated JSON advert list; sample tenant robots.txt served an HTTP 503 HTML error page (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'darwinbox',
    name: 'Darwinbox',
    endpoint: (board) => 'https://' + board + '/ms/candidateapi/job/alljobs',
    boardUrl: (board) => 'https://' + board + '/',
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public candidateapi job listing is paginated at 100 postings and carries each full description; browser-impersonating fallback may be required (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'dvinci',
    name: 'd.vinci',
    endpoint: (board) => `https://${encodeURIComponent(board)}/jobPublication/list.json`,
    boardUrl: (board) => `https://${encodeURIComponent(board)}/`,
    crawlPermission: 'allowed',
    robotsNote: 'robots.txt User-agent * Allow: / on FreeHire-verified Cadenas host (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'pageup',
    name: 'PageUp People',
    endpoint: (board) => board === '1023'
      ? 'https://jobs.northmemorial.com/nmh/en-us/search/?page-items=1000'
      : `https://careers.pageuppeople.com/${encodeURIComponent(board)}/cw/en/search/?page-items=1000`,
    boardUrl: (board) => board === '1023'
      ? 'https://jobs.northmemorial.com/nmh/en-us/search/?page-items=1000'
      : `https://careers.pageuppeople.com/${encodeURIComponent(board)}/cw/en/search/?page-items=1000`,
    crawlPermission: 'allowed',
    robotsNote: 'robots.txt disallows admin/staging paths only; public /cw/en/search path is allowed (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },

  {
    provider: 'workable',
    name: 'Workable',
    endpoint: (board) => `https://apply.workable.com/api/v1/widget/accounts/${board}?details=true`,
    boardUrl: (board) => `https://apply.workable.com/${board}/`,
    crawlPermission: 'allowed',
    robotsNote: 'Disallow пуст; Content-Signal ai-train=no — учить на содержимом нельзя',
    measuredAt: '2026-09-05',
  },
  {
    provider: 'recruitee',
    name: 'Recruitee',
    endpoint: (board) => `https://${board}.recruitee.com/api/offers/`,
    boardUrl: (board) => `https://${board}.recruitee.com/`,
    crawlPermission: 'allowed',
    robotsNote: 'Disallow: /v/ — /api/offers/ разрешён (замер 2026-09-05)',
    measuredAt: '2026-09-05',
  },
  {
    provider: 'smartrecruiters',
    name: 'SmartRecruiters',
    endpoint: (board) => `https://api.smartrecruiters.com/v1/companies/${board}/postings?limit=100`,
    boardUrl: (board) => `https://jobs.smartrecruiters.com/${board}`,
    crawlPermission: 'allowed',
    robotsNote:
      'robotsOverride владельца: открытый Job Postings API каталога вакансий компаний (замер 2026-09-14)',
    measuredAt: '2026-09-14',
  },
  {
    provider: 'breezy',
    name: 'Breezy HR',
    endpoint: (board) => `https://${board}.breezy.hr/json`,
    boardUrl: (board) => `https://${board}.breezy.hr`,
    crawlPermission: 'allowed',
    robotsNote: 'Публичная JSON-лента вакансий компании (замер 2026-09-14)',
    measuredAt: '2026-09-14',
  },
  {
    provider: 'bizneo',
    name: 'Bizneo HR',
    endpoint: (board) => `https://${encodeURIComponent(board)}/jobs?page=1`,
    boardUrl: (board) => `https://${encodeURIComponent(board)}/jobs`,
    crawlPermission: 'allowed',
    robotsNote: 'Tenant robots.txt allows job pages; sampled board only disallows /admin (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'gethired',
    name: 'GetHired',
    endpoint: (board) => `https://${encodeURIComponent(board)}.easyapply.co/rss`,
    boardUrl: (board) => `https://${encodeURIComponent(board)}.easyapply.co/rss`,
    crawlPermission: 'allowed',
    robotsNote: 'Tenant robots.txt allows /rss; disallows are limited to assets and account pages (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'coveto',
    name: 'Coveto',
    endpoint: (board) => `https://${encodeURIComponent(board)}.coveto.de/public/rss/`,
    boardUrl: (board) => `https://${encodeURIComponent(board)}.coveto.de/public/jobs/`,
    crawlPermission: 'allowed',
    robotsNote: 'k<customer>.coveto.de robots.txt Allow: /; public RSS path is allowed (checked 2026-12-05)',
    measuredAt: '2026-12-05',
  },
  {
    provider: 'applicantstack',
    name: 'ApplicantStack',
    endpoint: (board) => `https://${encodeURIComponent(board)}.applicantstack.com/x/openings`,
    boardUrl: (board) => `https://${encodeURIComponent(board)}.applicantstack.com/x/openings`,
    crawlPermission: 'allowed',
    robotsNote: 'Tenant robots.txt allows /x/openings and /x/detail with Crawl-delay: 5 (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'pinpoint',
    name: 'Pinpoint',
    endpoint: (board) => `https://${board}.pinpointhq.com/postings.json`,
    boardUrl: (board) => `https://${board}.pinpointhq.com`,
    crawlPermission: 'allowed',
    robotsNote: 'Публичная JSON-лента вакансий компании (замер 2026-09-14)',
    measuredAt: '2026-09-14',
  },
  {
    provider: 'keka',
    name: 'Keka',
    endpoint: (board) => `https://${board}.keka.com/careers/api/jobs/default/active`,
    boardUrl: (board) => `https://${board}.keka.com/careers`,
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public Keka active-jobs API (checked 2026-12-05)',
    measuredAt: '2026-12-05',
  },
  {
    provider: 'gohire',
    name: 'GoHire',
    endpoint: (board) => `https://jobs.gohire.io/${encodeURIComponent(board)}/?page=1`,
    boardUrl: (board) => `https://jobs.gohire.io/${encodeURIComponent(board)}/`,
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire paginated GoHire career pages with JobPosting detail reader (checked 2026-12-05)',
    measuredAt: '2026-12-05',
  },
  {
    provider: 'recruiterflow',
    name: 'RecruiterFlow',
    endpoint: (board) => `https://recruiterflow.com/${encodeURIComponent(board)}/jobs`,
    boardUrl: (board) => `https://recruiterflow.com/${encodeURIComponent(board)}/jobs`,
    crawlPermission: 'allowed',
    robotsNote: 'robots.txt Allow: /; public RecruiterFlow listing and JobPosting pages (checked 2026-12-05)',
    measuredAt: '2026-12-05',
  },
  {
    provider: 'jibe',
    name: 'Jibe',
    endpoint: (board) => `https://${board}/api/jobs?page=1&limit=100`,
    boardUrl: (board) => `https://${board}/`,
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public full-description Jibe jobs API (checked 2026-12-05)',
    measuredAt: '2026-12-05',
  },
  {
    provider: 'jobappnetwork',
    name: 'JobAppNetwork / TalentReef',
    endpoint: (board) => `https://prod-kong.internal.talentreef.com/apply/proxy-es/search-en-us/posting/_search?clientId=${encodeURIComponent(board)}`,
    boardUrl: (board) => `https://apply.jobappnetwork.com/clients/${encodeURIComponent(board)}`,
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public client-scoped TalentReef search API, externalOnly-filtered (checked 2026-12-05)',
    measuredAt: '2026-12-05',
  },
  {
    provider: 'personio',
    name: 'Personio',
    endpoint: (board) => `https://${board}.jobs.personio.de/xml`,
    boardUrl: (board) => `https://${board}.jobs.personio.de/`,
    crawlPermission: 'allowed',
    robotsNote: 'robots.txt отсутствует (404), запрета словами нет (замер 2026-09-18)',
    measuredAt: '2026-09-18',
  },
  {
    provider: 'bamboohr',
    name: 'BambooHR',
    endpoint: (board) => `https://${board}.bamboohr.com/careers/list`,
    boardUrl: (board) => `https://${board}.bamboohr.com/careers`,
    crawlPermission: 'allowed',
    robotsNote: 'User-Agent: * с пустым Disallow (замер 2026-11-09, B628)',
    measuredAt: '2026-11-09',
  },
  {
    provider: 'teamtailor',
    name: 'Teamtailor',
    endpoint: (board) => `https://${board}.teamtailor.com/jobs.rss`,
    boardUrl: (board) => `https://${board}.teamtailor.com/jobs`,
    crawlPermission: 'allowed',
    robotsNote:
      'Disallow только /app/, /messages/ и т.п. — /jobs.rss разрешён (замер 2026-11-09, B628)',
    measuredAt: '2026-11-09',
  },
  {
    provider: 'isolvedhire',
    name: 'isolved Hire',
    endpoint: (board) => `https://${encodeURIComponent(board)}.isolvedhire.com/sitemap.xml`,
    boardUrl: (board) => `https://${encodeURIComponent(board)}.isolvedhire.com/`,
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire upstream adapter reads the public sitemap and JobPosting JSON-LD pages (checked 2026-12-05)',
    measuredAt: '2026-12-05',
  },
  {
    provider: 'applicantpro',
    name: 'ApplicantPro',
    endpoint: (board) => `https://${encodeURIComponent(board)}.applicantpro.com/sitemap.xml`,
    boardUrl: (board) => `https://${encodeURIComponent(board)}.applicantpro.com/`,
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire upstream adapter reads the public sitemap and JobPosting JSON-LD pages (checked 2026-12-05)',
    measuredAt: '2026-12-05',
  },
  {
    provider: 'adpmyjobs',
    name: 'ADP MyJobs',
    endpoint: (board) => `https://myjobs.adp.com/public/staffing/v1/career-site/${encodeURIComponent(board)}`,
    boardUrl: (board) => `https://myjobs.adp.com/${encodeURIComponent(board)}`,
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public ADP MyJobs career-site and orgoid-authorized listing API (checked 2026-12-05)',
    measuredAt: '2026-12-05',
  },
  {
    provider: 'adp',
    name: 'ADP Workforce Now',
    endpoint: (board) => {
      const [cid, ccId] = board.split(':');
      const query = new URLSearchParams({ cid: cid ?? '', ccId: ccId ?? '', lang: 'en_US', locale: 'en_US', $top: '50', $skip: '0' });
      return `https://workforcenow.adp.com/mascsr/default/careercenter/public/events/staffing/v1/job-requisitions?${query}`;
    },
    boardUrl: (board) => {
      const [cid, ccId] = board.split(':');
      return `https://workforcenow.adp.com/mascsr/default/mdf/recruitment/recruitment.html?cid=${encodeURIComponent(cid ?? '')}&ccId=${encodeURIComponent(ccId ?? '')}`;
    },
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire upstream adapter uses the public cid/ccId job-requisition API (checked 2026-12-05)',
    measuredAt: '2026-12-05',
  },
  {
    provider: 'ukg',
    name: 'UKG Pro Recruiting',
    endpoint: (board) => {
      const [host, tenant, guid] = board.split('/');
      return `https://${host}/${tenant}/JobBoard/${guid}/JobBoardView/LoadSearchResults`;
    },
    boardUrl: (board) => {
      const [host, tenant, guid] = board.split('/');
      return `https://${host}/${tenant}/JobBoard/${guid}`;
    },
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire upstream adapter uses the public LoadSearchResults API; request permissions are host-specific (checked 2026-12-05)',
    measuredAt: '2026-12-05',
  },
  {
    provider: 'ukgready',
    name: 'UKG Ready',
    endpoint: (board) => {
      const [host, tenant] = board.split('/');
      return `https://${host}/ta/rest/ui/recruitment/companies/%7C${encodeURIComponent(tenant ?? '')}/job-requisitions?offset=1&size=200`;
    },
    boardUrl: (board) => {
      const [host, tenant] = board.split('/');
      return `https://${host}/ta/${tenant}.careers`;
    },
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire upstream adapter reads the public tenant REST API with the environment host embedded in the board key (checked 2026-12-05)',
    measuredAt: '2026-12-05',
  },
  {
    provider: 'clinch',
    name: 'ClinchTalent',
    endpoint: (board) => 'https://' + board + '/sitemap.xml',
    boardUrl: (board) => 'https://' + board + '/',
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public sitemap enumerates posting identities; detail hydration is paced and partial while AWS WAF permits it (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'concludis',
    name: 'concludis',
    endpoint: (board) => 'https://' + encodeURIComponent(board) + '.concludis.de/prj/lst/a181a603769c1f98ad927e7367c7aa51/GesamtlisteOffenePositionen.htm?page=1',
    boardUrl: (board) => 'https://' + encodeURIComponent(board) + '.concludis.de/',
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public paginated list states its total and posting pages carry schema.org JobPosting data (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'careerplug',
    name: 'CareerPlug',
    endpoint: (board) => `https://${board}.careerplug.com/jobs`,
    boardUrl: (board) => `https://${board}.careerplug.com/jobs`,
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire upstream adapter reads the public paginated career list and JSON-LD postings (checked 2026-12-05)',
    measuredAt: '2026-12-05',
  },
  {
    provider: 'jazzhr',
    name: 'JazzHR',
    endpoint: (board) => `https://${board}.applytojob.com/apply`,
    boardUrl: (board) => `https://${board}.applytojob.com/apply`,
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire upstream adapter reads the public listing and JobPosting JSON-LD pages (checked 2026-12-05)',
    measuredAt: '2026-12-05',
  },
  {
    provider: 'betterteam',
    name: 'Betterteam',
    endpoint: (board) => `https://${board}.betterteam.com/`,
    boardUrl: (board) => `https://${board}.betterteam.com/`,
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire upstream adapter reads the public career root and JobPosting JSON-LD pages (checked 2026-12-05)',
    measuredAt: '2026-12-05',
  },
  {
    provider: 'manatal',
    name: 'Manatal',
    endpoint: (board) => `https://open.api.manatal.com/open/v3/career-page/${encodeURIComponent(board)}/jobs/`,
    boardUrl: (board) => `https://www.careers-page.com/${board}`,
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire upstream adapter uses the public paginated career-page jobs API (checked 2026-12-05)',
    measuredAt: '2026-12-05',
  },
  {
    provider: 'hireology',
    name: 'Hireology',
    endpoint: (board) => `https://api.hireology.com/v1/careers/${encodeURIComponent(board)}`,
    boardUrl: (board) => `https://careers.hireology.com/${board}`,
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire upstream adapter uses the public company JSON:API (checked 2026-12-05)',
    measuredAt: '2026-12-05',
  },
  {
    provider: 'gupy',
    name: 'Gupy',
    endpoint: (board) => `https://private-api.gupy.io/job-publication/public/jobs?subdomain=${encodeURIComponent(board)}`,
    boardUrl: (board) => `https://${board}.gupy.io/`,
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire upstream adapter uses each public Gupy career-page subdomain (checked 2026-12-05)',
    measuredAt: '2026-12-05',
  },
  {
    provider: 'solides',
    name: 'Sólides',
    endpoint: (board) => `https://apigw.solides.com.br/jobs/v3/home/vacancy?slug=${encodeURIComponent(board)}&take=25&page=1`,
    boardUrl: (board) => `https://${board}.vagas.solides.com.br/`,
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire upstream adapter uses the public tenant jobs API (checked 2026-12-05)',
    measuredAt: '2026-12-05',
  },
  {
    provider: 'inhire',
    name: 'InHire',
    endpoint: (_board) => 'https://api.inhire.app/job-posts/public/pages',
    boardUrl: (board) => `https://${encodeURIComponent(board)}.inhire.app/jobs`,
    crawlPermission: 'allowed',
    robotsNote: 'robots.txt User-agent * allows search/reference and disallows AI training; collector uses public job APIs (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'icims',
    name: 'iCIMS',
    endpoint: (board) => board.includes('.')
      ? `https://${board}/sitemap.xml`
      : `https://careers-${board}.icims.com/sitemap.xml`,
    boardUrl: (board) => board.includes('.')
      ? `https://${board}/careers-home/jobs`
      : `https://careers-${board}.icims.com/jobs`,
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public sitemap and JobPosting detail reader (checked 2026-12-05)',
    measuredAt: '2026-12-05',
  },
  {
    provider: 'jobvite',
    name: 'Jobvite',
    endpoint: (board) => `https://jobs.jobvite.com/${board}/jobs`,
    boardUrl: (board) => `https://jobs.jobvite.com/${board}/jobs`,
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public career listing and JobPosting detail reader (checked 2026-12-05)',
    measuredAt: '2026-12-05',
  },
  {
    provider: 'oracle',
    name: 'Oracle Recruiting',
    endpoint: (board) => {
      const [host = '', site = ''] = board.split('/');
      return `https://${host}/hcmUI/CandidateExperience/en/sites/${encodeURIComponent(site)}/jobs`;
    },
    boardUrl: (board) => {
      const [host = '', site = ''] = board.split('/');
      return `https://${host}/hcmUI/CandidateExperience/en/sites/${encodeURIComponent(site)}/jobs`;
    },
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public Oracle Recruiting reader (checked 2026-12-05)',
    measuredAt: '2026-12-05',
  },
  {
    provider: 'successfactors',
    name: 'SAP SuccessFactors',
    endpoint: (board) => `https://${board}/job_sitemap.xml`,
    boardUrl: (board) => `https://${board}/`,
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public job sitemap and JobPosting microdata reader (checked 2026-12-05)',
    measuredAt: '2026-12-05',
  },
  {
    provider: 'dayforce',
    name: 'Dayforce',
    endpoint: (board) => {
      const [tenant = '', site = '', culture = 'en-US'] = board.split('/');
      return `https://jobs.dayforcehcm.com/api/geo/${encodeURIComponent(tenant)}/jobposting/search?site=${encodeURIComponent(site)}&culture=${encodeURIComponent(culture)}`;
    },
    boardUrl: (board) => {
      const [tenant = '', site = '', culture = 'en-US'] = board.split('/');
      return `https://jobs.dayforcehcm.com/${encodeURIComponent(culture)}/${encodeURIComponent(tenant)}/${encodeURIComponent(site)}`;
    },
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public Dayforce listing API with CSRF bootstrap (checked 2026-12-05)',
    measuredAt: '2026-12-05',
  },
  {
    provider: 'comeet',
    name: 'Comeet',
    endpoint: (board) => `https://www.comeet.com/jobs/${board}`,
    boardUrl: (board) => `https://www.comeet.com/jobs/${board}`,
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public Comeet careers token and positions API (checked 2026-12-05)',
    measuredAt: '2026-12-05',
  },
  {
    provider: 'zohorecruit',
    name: 'Zoho Recruit',
    endpoint: (board) => `https://${board}/jobs/Careers`,
    boardUrl: (board) => `https://${board}/jobs/Careers`,
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public Zoho Recruit career listing and detail-page reader (checked 2026-12-05)',
    measuredAt: '2026-12-05',
  },
  {
    provider: 'softgarden',
    name: 'softgarden',
    endpoint: (board) => `https://${encodeURIComponent(board)}.career.softgarden.de/jobs.feed.json`,
    boardUrl: (board) => `https://${encodeURIComponent(board)}.softgarden.io/`,
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public full-board JSON feed with HTML fallback (checked 2026-12-05)',
    measuredAt: '2026-12-05',
  },
  {
    provider: 'hrmos',
    name: 'HRMOS',
    endpoint: (board) => `https://hrmos.co/pages/${encodeURIComponent(board)}/jobs`,
    boardUrl: (board) => `https://hrmos.co/pages/${encodeURIComponent(board)}/jobs`,
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire paginated HRMOS career listing with JobPosting detail reader (checked 2026-12-05)',
    measuredAt: '2026-12-05',
  },
  {
    provider: 'pandape',
    name: 'Pandapé Brazil',
    endpoint: (board) => `https://${encodeURIComponent(board)}.pandape.infojobs.com.br/ListVacancies`,
    boardUrl: (board) => `https://${encodeURIComponent(board)}.pandape.infojobs.com.br/`,
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public paginated Pandapé InfoJobs listing, globally paced (checked 2026-12-05)',
    measuredAt: '2026-12-05',
  },
  {
    provider: 'pandapelatam',
    name: 'Pandapé LATAM',
    endpoint: (board) => `https://${encodeURIComponent(board)}.pandape.computrabajo.com/ListVacancies`,
    boardUrl: (board) => `https://${encodeURIComponent(board)}.pandape.computrabajo.com/`,
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public paginated Pandapé Computrabajo listing, globally paced (checked 2026-12-05)',
    measuredAt: '2026-12-05',
  },
  {
    provider: 'radancy',
    name: 'Radancy TalentBrew',
    endpoint: (board) => `https://${board}/sitemap.xml`,
    boardUrl: (board) => `https://${board}/`,
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public sitemap and JobPosting detail reader (checked 2026-12-05)',
    measuredAt: '2026-12-05',
  },
  {
    provider: 'applitrack',
    name: 'AppliTrack',
    endpoint: (board) => `https://www.applitrack.com/${encodeURIComponent(board)}/onlineapp/jobpostings/Output.asp?AppliTrackLayoutMode=condensed&all=1`,
    boardUrl: (board) => `https://www.applitrack.com/${encodeURIComponent(board)}/onlineapp/jobpostings/view.asp`,
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public AppliTrack Output.asp listing with complete document.write parsing (checked 2026-12-05)',
    measuredAt: '2026-12-05',
  },
  {
    provider: 'workstream',
    name: 'Workstream',
    endpoint: (board) => `https://www.workstream.us/j/${encodeURIComponent(board)}/positions`,
    boardUrl: (board) => `https://www.workstream.us/j/${encodeURIComponent(board)}/positions`,
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public Workstream career listing with shared 1 request/sec pacing (checked 2026-12-05)',
    measuredAt: '2026-12-05',
  },
  {
    provider: 'cornerstone',
    name: 'Cornerstone OnDemand',
    endpoint: (board) => `https://${encodeURIComponent(board)}.csod.com/ux/ats/careersite/1/home?c=${encodeURIComponent(board)}`,
    boardUrl: (board) => `https://${encodeURIComponent(board)}.csod.com/ux/ats/careersite/1/home?c=${encodeURIComponent(board)}`,
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public Cornerstone career-site token and requisition API (checked 2026-12-05)',
    measuredAt: '2026-12-05',
  },
  {
    provider: 'hrmdirect',
    name: 'HRM Direct / ClearCompany',
    endpoint: (board) => `https://apply.clearcompany.com/${encodeURIComponent(board)}`,
    boardUrl: (board) => `https://apply.clearcompany.com/${encodeURIComponent(board)}`,
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public ClearCompany career-site API for migrated HRM Direct tenants (checked 2026-12-05)',
    measuredAt: '2026-12-05',
  },
  {
    provider: 'phenom',
    name: 'Phenom People',
    endpoint: (board) => `https://${board}/widgets`,
    boardUrl: (board) => `https://${board}/`,
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public Phenom widgets API with bounded partial hydration (checked 2026-12-05)',
    measuredAt: '2026-12-05',
  },
  {
    provider: 'taleo',
    name: 'Oracle Taleo',
    endpoint: (board) => {
      const [host = '', section = ''] = board.split('/');
      return `https://${host}/careersection/${encodeURIComponent(section)}/jobsearch.ftl?lang=en`;
    },
    boardUrl: (board) => {
      const [host = '', section = ''] = board.split('/');
      return `https://${host}/careersection/${encodeURIComponent(section)}/jobsearch.ftl?lang=en`;
    },
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public Taleo careersection and session-bound listing API (checked 2026-12-05)',
    measuredAt: '2026-12-05',
  },
  {
    provider: 'paycor',
    name: 'Paycor Recruiting',
    endpoint: (board) => `https://recruitingbypaycor.com/career/CareerHome.action?clientId=${encodeURIComponent(board)}`,
    boardUrl: (board) => `https://recruitingbypaycor.com/career/CareerHome.action?clientId=${encodeURIComponent(board)}`,
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public Paycor listing and detail-page reader (checked 2026-12-05)',
    measuredAt: '2026-12-05',
  },
  {
    provider: 'gusto',
    name: 'Gusto Hiring',
    endpoint: (board) => `https://jobs.gusto.com/boards/${encodeURIComponent(board)}`,
    boardUrl: (board) => `https://jobs.gusto.com/boards/${encodeURIComponent(board)}`,
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public paginated Gusto Hiring board with detail-page hydration (checked 2026-12-05)',
    measuredAt: '2026-12-05',
  },
  {
    provider: 'trakstar',
    name: 'Trakstar Hire',
    endpoint: (board) => `https://${board}.hire.trakstar.com/jobfeeds/${encodeURIComponent(board)}`,
    boardUrl: (board) => `https://${board}.hire.trakstar.com/jobs`,
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public Trakstar Hire RSS listing (checked 2026-12-05)',
    measuredAt: '2026-12-05',
  },
  {
    provider: 'factorial',
    name: 'Factorial',
    endpoint: (board) => `https://${board}/`,
    boardUrl: (board) => `https://${board}/`,
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public Factorial job-link and server-rendered detail reader (checked 2026-12-05)',
    measuredAt: '2026-12-05',
  },
  {
    provider: 'hiringthing',
    name: 'HiringThing',
    endpoint: (board) => `https://${board}/`,
    boardUrl: (board) => `https://${board}/`,
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public HiringThing listing validation and JobPosting detail reader (checked 2026-12-05)',
    measuredAt: '2026-12-05',
  },
  // B646-5: три провайдера перенесены из freehire (MIT, NOTICE); разбор — atsListingReaders.
  {
    provider: 'paylocity',
    name: 'Paylocity',
    // Доска — GUID компании; весь список одним HTML с window.pageData.Jobs.
    endpoint: (board) => `${PAYLOCITY_BASE}/Recruiting/Jobs/All/${board}`,
    boardUrl: (board) => `${PAYLOCITY_BASE}/Recruiting/Jobs/All/${board}`,
    crawlPermission: 'allowed',
    robotsNote:
      'robots.txt отсутствует (404), запрета словами нет; Cabot Properties — 8 вакансий одной страницей, текст только обрезком (замер 2026-11-11, B646-5)',
    measuredAt: '2026-11-11',
  },
  {
    provider: 'join',
    name: 'JOIN',
    // Доска — числовой id компании; pageSize больше 5 Join отвергает 422.
    endpoint: (board) =>
      `https://join.com/api/public/companies/${board}/jobs?page=1&pageSize=${JOIN_PAGE_SIZE}`,
    boardUrl: (board) => `https://join.com/companies/${board}`,
    crawlPermission: 'allowed',
    robotsNote:
      'Disallow только /*/lp/ — /api/public/ разрешён; Just Hiring (167291) — 2 вакансии, текста в списке нет; лимит частоты ~2 запроса/с (freehire) (замер 2026-11-11, B646-5)',
    measuredAt: '2026-11-11',
  },
  {
    provider: 'bullhorn',
    name: 'Bullhorn',
    endpoint: (board) => {
      const [cluster = '', token = ''] = board.split(':');
      const query = new URLSearchParams({ query: '(isOpen:1)', fields: 'id,title,publicDescription,address(city,state,countryName),dateAdded,employmentType', sort: '-dateAdded', count: '500', start: '0' });
      return 'https://public-rest' + cluster + '.bullhornstaffing.com/rest-services/' + encodeURIComponent(token) + '/search/JobOrder?' + query.toString();
    },
    boardUrl: (board) => {
      const [cluster = '', token = ''] = board.split(':');
      return 'https://public-rest' + cluster + '.bullhornstaffing.com/rest-services/' + encodeURIComponent(token) + '/search/JobOrder';
    },
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public keyless JobOrder REST search exposes the published staffing-board postings (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'paradox',
    name: 'Paradox / Olivia',
    endpoint: (board) => {
      const [host = '', site = ''] = board.split('/');
      const query = new URLSearchParams({ compsite_slug: site, limit: '100', page: '1' });
      return 'https://' + host + '/api/job-list-site-ui/search-job?' + query.toString();
    },
    boardUrl: (board) => 'https://' + board + '/co/' + encodeURIComponent(board.split('/')[1] ?? ''),
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public XHR JSON listing and detail APIs are used; every request is paced at about 1.4 requests per second (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'neogov',
    name: 'NEOGOV',
    endpoint: (board) => {
      const [domain = '', agency = ''] = board.split('/');
      const query = new URLSearchParams({ agency, sort: 'PositionTitle', isDescendingSort: 'false', page: '1' });
      return 'https://www.' + domain + '/careers/home/index?' + query.toString();
    },
    boardUrl: (board) => {
      const [domain = '', agency = ''] = board.split('/');
      return 'https://www.' + domain + '/careers/' + encodeURIComponent(agency) + '/jobs';
    },
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public XHR portal listing and details. Sample robots.txt on governmentjobs.com says User-agent * Disallow: /; OpenQareer owner instructed collection of public job listings (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'onlyfy',
    name: 'onlyfy by XING',
    endpoint: (board) => 'https://' + encodeURIComponent(board) + '.onlyfy.jobs/candidate/job/ajax_list?display_length=100&page=1',
    boardUrl: (board) => 'https://' + encodeURIComponent(board) + '.onlyfy.jobs/',
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire paginated onlyfy public HTML listing and JobPosting detail pages; source poll interval is one hour (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'careerspage',
    name: 'Careers Page',
    endpoint: (board) => 'https://' + encodeURIComponent(board) + '.careers-page.com/?page=1',
    boardUrl: (board) => 'https://' + encodeURIComponent(board) + '.careers-page.com/',
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public paginated tenant listing links to JSON-LD job details; detail requests are kept to a small pool (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'hrmanager',
    name: 'HR-Manager',
    endpoint: (board) => 'https://api.hr-manager.net/jobportal.svc/' + encodeURIComponent(board) + '/positionlist/json/?incads=1&take=2000',
    boardUrl: (board) => 'https://candidate.hr-manager.net/' + encodeURIComponent(board),
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public keyless positionlist JSON returns full job advertisements inline (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'hiringroom',
    name: 'HiringRoom',
    endpoint: (board) => 'https://' + encodeURIComponent(board) + '.hiringroom.com/jobs/getVacanciesForPortal/1',
    boardUrl: (board) => 'https://' + encodeURIComponent(board) + '.hiringroom.com/jobs',
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public paginated portal API returns vacancy count and cards; detail pages provide full descriptions (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'harri',
    name: 'Harri',
    endpoint: (board) => 'https://gateway.harri.com/core/api/v1/profile/slug/' + encodeURIComponent(board),
    boardUrl: (board) => 'https://harri.com/' + encodeURIComponent(board),
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public brand lookup, paginated career search and posting details; requests are paced at five per second (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'hirehive',
    name: 'HireHive',
    endpoint: (board) => 'https://' + encodeURIComponent(board) + '.hirehive.com/api/v2/jobs?page=1&page_size=100',
    boardUrl: (board) => 'https://' + encodeURIComponent(board) + '.hirehive.com/jobs',
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public paginated /api/v2/jobs listing declares total_items and full job bodies (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'likeit',
    name: 'Likeit',
    endpoint: (board) => 'https://' + encodeURIComponent(board) + '.likeit.fi/jsp/duuni/AdvertRss.jsp',
    boardUrl: (board) => 'https://' + encodeURIComponent(board) + '.likeit.fi/',
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public unpaginated RSS feed carries the full vacancy body and location (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'livehire',
    name: 'LiveHire',
    endpoint: (_board) => 'https://www.livehire.com/careers-api/talent-job-search',
    boardUrl: (board) => 'https://www.livehire.com/careers/' + encodeURIComponent(board),
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public tenant-scoped careers API supports page/size search and posting detail lookup (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'jobspage',
    name: 'Jobspage',
    endpoint: (board) => 'https://' + encodeURIComponent(board) + '.jobspage.co/',
    boardUrl: (board) => 'https://' + encodeURIComponent(board) + '.jobspage.co/',
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public Next.js listing embeds jobsData and posting pages carry JobPosting JSON-LD (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'easycruit',
    name: 'EasyCruit',
    endpoint: (board) => 'https://' + encodeURIComponent(board) + '.easycruit.com/export/xml/vacancy/list.xml',
    boardUrl: (board) => 'https://' + encodeURIComponent(board) + '.easycruit.com/',
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public unpaginated XML vacancy list and per-vacancy detail exports (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'dover',
    name: 'Dover',
    endpoint: (board) => 'https://app.dover.com/api/v1/careers-page-slug/' + encodeURIComponent(board),
    boardUrl: (board) => 'https://app.dover.com/jobs/' + encodeURIComponent(board),
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public slug resolution and paginated jobs API; public apply/detail endpoints hydrate the descriptions (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'enlizt',
    name: 'Enlizt',
    endpoint: (board) => 'https://' + encodeURIComponent(board) + '.enlizt.me/',
    boardUrl: (board) => 'https://' + encodeURIComponent(board) + '.enlizt.me/',
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public tenant root lists /vagas pages with schema.org JobPosting details (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'eploy',
    name: 'Eploy',
    endpoint: (board) => 'https://' + board + '/live-jobs.xml',
    boardUrl: (board) => 'https://' + board + '/careers',
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public live-jobs.xml enumerates the unpaginated vacancy inventory; details carry schema.org JobPosting or a known Eploy description container (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'opencats',
    name: 'OpenCATS',
    endpoint: (board) => 'https://' + board.replace(/\/+$/, '') + '/index.php?m=careers&p=showAll',
    boardUrl: (board) => 'https://' + board.replace(/\/+$/, '') + '/index.php?m=careers&p=showAll',
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public OpenCATS showAll page lists open postings; detail pages provide the body and labelled fields (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'briefhq',
    name: 'BriefHQ careers',
    endpoint: (board) => 'https://' + board.replace(/\/+$/, ''),
    boardUrl: (board) => 'https://' + board.replace(/\/+$/, ''),
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public static careers page embeds complete schema.org JobPosting records (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'beesite',
    name: 'BeeSite',
    endpoint: (board) => 'https://' + board + '/search?data=' + encodeURIComponent(JSON.stringify({ LanguageCode: 'EN', SearchParameters: { FirstItem: 1, CountItem: 100 } })),
    boardUrl: (board) => 'https://' + board + '/',
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public keyless SearchResult API provides a declared total and paginated job metadata (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'catchtalents',
    name: 'Catch Talents',
    endpoint: (board) => 'https://api.catch-talents.de/jobboard/companies/' + encodeURIComponent(board) + '/jobs?offset=0&limit=25',
    boardUrl: (board) => 'https://jobboard.catch-talents.de/companies/' + encodeURIComponent(board),
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public paginated company API and per-posting detail endpoint (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'catsone',
    name: 'CATSone',
    endpoint: (board) => 'https://' + board + '/careers',
    boardUrl: (board) => 'https://' + board + '/careers',
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public CATS careers table lists all active jobs; each same-host detail page supplies the posting description (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'odoo',
    name: 'Odoo Recruitment',
    endpoint: (board) => 'https://' + board + '/jobs',
    boardUrl: (board) => 'https://' + board + '/jobs',
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public Odoo website_hr_recruitment listing and JobPosting microdata pages (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'talentclue',
    name: 'Talent Clue',
    endpoint: (board) => 'https://api.talentclue.com/jswidget-ajax/jswidget/jobs/' + encodeURIComponent(board) + '/eyJjZGVmIjpmYWxzZSwiY2xvc2VkSm9ic09mVGhlTGFzdE1vbnRocyI6IjEyIiwiY29udHJhY3QiOmZhbHNlLCJjb3VudHJpZXMiOm51bGwsImRlcGFydG1lbnQiOltdLCJpbmNsdWRlT25seUNsb3NlZEpvYnMiOmZhbHNlLCJpbmR1c3RyeSI6W10sImxhbmciOiJlcyIsIm9wIjoxLCJwb3NpdGlvbiI6W10sInByb3ZpbmNlcyI6W10sInNob3dBcmNoaXZlZEpvYnMiOmZhbHNlLCJzdWJzIjoiMSJ9',
    boardUrl: (_board) => 'https://talentclue.com/',
    crawlPermission: 'allowed',
    robotsNote: 'robots.txt sets Crawl-delay: 10 on API and tenant hosts; adapter shares a 10-second global request pace (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'talentstorm',
    name: 'Talentstorm',
    endpoint: (board) => 'https://api.talentstorm.de/api/v1/joboffers/basic/' + encodeURIComponent(board) + '?pagination=false',
    boardUrl: (board) => 'https://' + encodeURIComponent(board) + '.talentstorm.de/',
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public unpaginated joboffers API requires tenant Origin header and includes the full description (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'vention',
    name: 'Vention / iTechArt',
    endpoint: (board) => 'https://' + board + '/api/v2/pages/?type=join_vacancy.VacancyPage&fields=*&limit=20&offset=0',
    boardUrl: (board) => 'https://' + board + '/',
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public paginated Wagtail vacancies API includes the full posting body and native total_count (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'compleo',
    name: 'Compleo',
    endpoint: (_board) => 'https://jobs.compleo.app/sitemap.xml',
    boardUrl: (board) => 'https://jobs.compleo.app/' + encodeURIComponent(board) + '/',
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public platform sitemap includes tenant-scoped jobdetail pages; tenant robots.txt not checked locally (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'earcu',
    name: 'eArcu',
    endpoint: (board) => 'https://' + board + '/jobs/rss',
    boardUrl: (board) => 'https://' + board + '/jobs',
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public tenant RSS feed at /jobs/rss; tenant robots.txt not checked locally (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'epam',
    name: 'EPAM Careers',
    endpoint: (board) => 'https://' + board + '/sitemap.xml.gz',
    boardUrl: (board) => 'https://' + board + '/en',
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public gzip sitemap and English JobPosting pages; robots.txt not checked locally (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'wpyoast',
    name: 'WordPress Yoast job listings',
    endpoint: (board) => 'https://' + board + '/sitemap.xml',
    boardUrl: (board) => 'https://' + board + '/',
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public job_listing sitemap and JobPosting pages; tenant robots.txt not checked locally (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'hroffice',
    name: 'HR Office',
    endpoint: (board) => 'https://' + encodeURIComponent(board) + '.inhroffice.com/api/nl/vacancies',
    boardUrl: (board) => 'https://' + encodeURIComponent(board) + '.inhroffice.com/',
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public unpaginated tenant JSON listing and vacancy pages; tenant robots.txt not checked locally (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'higherme',
    name: 'HigherMe',
    endpoint: (board) => {
      const query = new URLSearchParams({
        page: '1',
        limit: '100',
        includes: 'location,location.brand',
        'filters[brand.id]': board,
      });
      return 'https://api.higherme.com/classic/jobs?' + query.toString();
    },
    boardUrl: (board) => 'https://app.higherme.com/careers/' + encodeURIComponent(board),
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public brand-filtered API; its WAF rate limit was triggered after about 70 requests in six minutes, so requests are serialized with a conservative 30-second interval (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'velorahr',
    name: 'Velora HR',
    endpoint: (board) => {
      const query = new URLSearchParams({ filter: '{}', range: '[0,999]', sort: '["id","DESC"]' });
      return 'https://api.velorahr.com/api/public/career-site/' + encodeURIComponent(board) + '/offers?' + query.toString();
    },
    boardUrl: (board) => 'https://api.velorahr.com/api/public/career-site/' + encodeURIComponent(board),
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public career-site API returns the complete offers with inline bodies; requests are paced one second apart (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'friendwork',
    name: 'FriendWork',
    endpoint: (board) => 'https://api.friend.work/Publication/CareerPortal?' + new URLSearchParams({ token: board }).toString(),
    boardUrl: (board) => 'https://jobs.friend.work/' + encodeURIComponent(board),
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public tenant CareerPortal endpoint returns the full published list; provider requires serialized requests (source snapshot 2026-12-03)',
    measuredAt: '2026-12-03',
  },
  {
    provider: 'hurma',
    name: 'Hurma',
    endpoint: (board) => 'https://' + encodeURIComponent(board) + '.hurma.work/api/v1/public-vacancies?page=1&per_page=100',
    boardUrl: (board) => 'https://' + encodeURIComponent(board) + '.hurma.work/',
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public paginated JSON API requires the X-Requested-With header; tenant robots.txt not checked locally (source snapshot 2026-12-03)',
    measuredAt: '2026-12-03',
  },
  {
    provider: 'kenjo',
    name: 'Kenjo',
    endpoint: (board) => 'https://' + encodeURIComponent(board) + '.kenjo.io/api/controller/career-site/public/' + encodeURIComponent(board) + '/positions',
    boardUrl: (board) => 'https://' + encodeURIComponent(board) + '.kenjo.io/',
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public tenant JSON API is hosted on each tenant origin; tenant robots.txt not checked locally (provider notes live-verified 2026-10-25)',
    measuredAt: '2026-10-25',
  },
  {
    provider: 'polymer',
    name: 'Polymer',
    endpoint: (board) => 'https://api.polymer.co/v1/hire/organizations/' + encodeURIComponent(board) + '/jobs?page=1',
    boardUrl: (board) => 'https://jobs.polymer.co/' + encodeURIComponent(board),
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public paginated organization API; detail endpoint supplies posting bodies (source snapshot 2026-12-03)',
    measuredAt: '2026-12-03',
  },
  {
    provider: 'recruitify',
    name: 'Recruitify',
    endpoint: (_board) => 'https://api.recruitify.ai/apply/project?page=1',
    boardUrl: (board) => 'https://' + encodeURIComponent(board) + '.recruitify.ai/',
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public paginated API selects tenant by Origin and Referer; requests use a shared conservative pace (source snapshot 2026-12-03)',
    measuredAt: '2026-12-03',
  },
  {
    provider: 'werecruit',
    name: 'Werecruit',
    endpoint: (board) => {
      const [locale = '', tenant = ''] = board.split('/');
      return 'https://careers.werecruit.io/' + encodeURIComponent(locale) + '/' + encodeURIComponent(tenant);
    },
    boardUrl: (board) => {
      const [locale = '', tenant = ''] = board.split('/');
      return 'https://careers.werecruit.io/' + encodeURIComponent(locale) + '/' + encodeURIComponent(tenant);
    },
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public tenant listing embeds the full open-postings array; tenant robots.txt not checked locally (source snapshot 2026-12-03)',
    measuredAt: '2026-12-03',
  },
  {
    provider: 'senior',
    name: 'Senior Portal de Talentos',
    endpoint: (_board) => 'https://platform.senior.com.br/t/senior.com.br/bridge/1.0/anonymous/rest/hcm/careersmanagercandidate/queries/searchVacancies',
    boardUrl: (board) => 'https://' + encodeURIComponent(board) + '.portaldetalentos.senior.com.br/',
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public keyless POST API resolves tenant profile, pages vacancies, then fetches posting descriptions (source snapshot 2026-12-03)',
    measuredAt: '2026-12-03',
  },
  {
    provider: 'loxo',
    name: 'Loxo',
    endpoint: (board) => 'https://' + board,
    boardUrl: (board) => 'https://' + board,
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public server-rendered agency board; shared app.loxo.co host uses a 350 ms request spacing (source snapshot 2026-12-03)',
    measuredAt: '2026-12-03',
  },
  {
    provider: 'hcshiring',
    name: 'HCS Hiring / symplr',
    endpoint: (board) => 'https://' + encodeURIComponent(board) + '.hcshiring.com/api/jobs?page=1',
    boardUrl: (board) => 'https://' + encodeURIComponent(board) + '.hcshiring.com/',
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public paginated tenant API verifies totalJobs against distinct IDs; detail API carries descriptions (provider notes live-verified 2026-10-20)',
    measuredAt: '2026-10-20',
  },
  {
    provider: 'meincheckin',
    name: 'CHECK-IN career portal',
    endpoint: (board) => 'https://www.mein-check-in.de/' + encodeURIComponent(board),
    boardUrl: (board) => 'https://www.mein-check-in.de/' + encodeURIComponent(board),
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public tenant menu links open postings on www or vr Mein-Check-in host; tenant robots.txt not checked locally (source snapshot 2026-12-03)',
    measuredAt: '2026-12-03',
  },
  {
    provider: 'spark',
    name: 'Spark.work',
    endpoint: (_board) => 'https://hub.spark.work/api/jobOpenings?pageNumber=1&pageSize=100',
    boardUrl: (board) => 'https://' + encodeURIComponent(board) + '.spark.work/career/',
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public paginated workspace API requires X-workspace header and carries listing descriptions inline (source snapshot 2026-12-03)',
    measuredAt: '2026-12-03',
  },
  {
    provider: 'erecruiter',
    name: 'eRecruiter Polska',
    endpoint: (board) => 'https://skk.erecruiter.pl/GetHtml.ashx?' + new URLSearchParams({ cfg: board, grid: 'rows', pn: '1' }).toString(),
    boardUrl: (board) => 'https://skk.erecruiter.pl/GetHtml.ashx?' + new URLSearchParams({ cfg: board, grid: 'rows', pn: '1' }).toString(),
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public JSONP listing uses a 32-hex config token and paginates to the page-1 total marker (source snapshot 2026-12-03)',
    measuredAt: '2026-12-03',
  },
  {
    provider: 'umantis',
    name: 'Umantis',
    endpoint: (board) => 'https://' + encodeURIComponent(board) + '/Jobs/All',
    boardUrl: (board) => 'https://' + encodeURIComponent(board) + '/Jobs/All',
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public server-rendered /Jobs/All listing follows tokenized pagination and job detail pages (source snapshot 2026-12-03)',
    measuredAt: '2026-12-03',
  },
  {
    provider: 'cvwarehouse',
    name: 'CVWarehouse',
    endpoint: (board) => 'https://jobpage.cvwarehouse.com/?' + new URLSearchParams({ companyGuid: board }).toString(),
    boardUrl: (board) => 'https://jobpage.cvwarehouse.com/?' + new URLSearchParams({ companyGuid: board }).toString(),
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public shared-host career pages are tenant-keyed by companyGuid and include listing rows plus detail bodies (source snapshot 2026-12-03)',
    measuredAt: '2026-12-03',
  },
  {
    provider: 'idealtraits',
    name: 'IdealTraits',
    endpoint: (board) => 'https://app.idealtraits.com/company/' + btoa(board) + '/careers?page=1',
    boardUrl: (board) => 'https://app.idealtraits.com/company/' + btoa(board) + '/careers',
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public paginated career-site XHR requires X-Requested-With; listing jobcount is checked across pages (source snapshot 2026-12-03)',
    measuredAt: '2026-12-03',
  },
  {
    provider: 'recrutei',
    name: 'Recrutei',
    endpoint: (board) => 'https://api.recrutei.com.br/api/v2/vacancies/per-departments/' + encodeURIComponent(board),
    boardUrl: (board) => 'https://jobs.recrutei.com.br/' + encodeURIComponent(board),
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public tenant POST endpoint declares a total across department groups; detail pages provide JobPosting JSON-LD (source snapshot 2026-12-03)',
    measuredAt: '2026-12-03',
  },
  {
    provider: 'potok',
    name: 'Potok',
    endpoint: (board) => 'https://' + encodeURIComponent(board) + '.potok.io/open/jobs/',
    boardUrl: (board) => 'https://' + encodeURIComponent(board) + '.potok.io/open/jobs/',
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public tenant HTML lists all open postings; detail pages provide the job body (source snapshot 2026-12-03)',
    measuredAt: '2026-12-03',
  },
  {
    provider: 'epreselec',
    name: 'Epreselec',
    endpoint: (board) => 'https://' + encodeURIComponent(board) + '.epreselec.com/Ofertas/Ofertas.aspx',
    boardUrl: (board) => 'https://' + encodeURIComponent(board) + '.epreselec.com/Ofertas/Ofertas.aspx',
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public ASP.NET tenant page states and checks the full offer count; transient HTTP 405 is retried (source snapshot 2026-12-03)',
    measuredAt: '2026-12-03',
  },
  {
    provider: 'luxoft',
    name: 'Luxoft Careers',
    endpoint: (board) => 'https://' + board + '/jobs?perPage=60',
    boardUrl: (board) => 'https://' + board + '/jobs',
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire paginated HTML listing links to JobPosting JSON-LD pages; tenant robots.txt not checked locally (source snapshot 2026-12-03)',
    measuredAt: '2026-12-03',
  },
  {
    provider: 'njoyn',
    name: 'Njoyn',
    endpoint: (board) => {
      const [tenant = '', site = '', clid = ''] = board.toLowerCase().split('/');
      return 'https://' + encodeURIComponent(tenant) + '.njoyn.com/' + encodeURIComponent(site) + '/xweb/xweb.asp?' +
        new URLSearchParams({ NTKN: 'c', clid, Page: 'joblisting', lang: '1', pn: '1' }).toString();
    },
    boardUrl: (board) => {
      const [tenant = '', site = '', clid = ''] = board.toLowerCase().split('/');
      return 'https://' + encodeURIComponent(tenant) + '.njoyn.com/' + encodeURIComponent(site) + '/xweb/xweb.asp?' +
        new URLSearchParams({ NTKN: 'c', clid, Page: 'joblisting', lang: '1', pn: '1' }).toString();
    },
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire provider notes report no robots.txt and a 5-second per-board pace; some egresses are refused by Radware/XWP10022 (source snapshot 2026-12-03)',
    measuredAt: '2026-12-03',
  },
  {
    provider: 'brassring',
    name: 'BrassRing / Talent Gateway',
    endpoint: (board) => {
      const match = /^([^?]+)\?partnerid=([0-9]+)&siteid=([0-9]+)$/i.exec(board);
      if (!match) return 'https://invalid.brassring.com/';
      return 'https://' + match[1] + '/TGnewUI/Search/Home/Home?' +
        new URLSearchParams({ partnerid: match[2]!, siteid: match[3]! }).toString();
    },
    boardUrl: (board) => {
      const match = /^([^?]+)\?partnerid=([0-9]+)&siteid=([0-9]+)$/i.exec(board);
      if (!match) return 'https://invalid.brassring.com/';
      return 'https://' + match[1] + '/TGnewUI/Search/Home/Home?' +
        new URLSearchParams({ partnerid: match[2]!, siteid: match[3]! }).toString();
    },
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public Talent Gateway JSON endpoints require the session cookies and request token provided by the board home page (source snapshot 2026-12-03)',
    measuredAt: '2026-12-03',
  },
  {
    provider: 'trinethire',
    name: 'TriNet Hire',
    endpoint: (board) => 'https://app.trinethire.com/companies/' + encodeURIComponent(board) + '/jobs',
    boardUrl: (board) => 'https://app.trinethire.com/companies/' + encodeURIComponent(board) + '/jobs',
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public tenant HTML lists job rows; posting pages provide descriptions and metadata (source snapshot 2026-12-03)',
    measuredAt: '2026-12-03',
  },
  {
    provider: 'viterbit',
    name: 'Viterbit',
    endpoint: (board) => 'https://' + encodeURIComponent(board) + '.viterbit.site/',
    boardUrl: (board) => 'https://' + encodeURIComponent(board) + '.viterbit.site/',
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public single-page job list and JobPosting detail pages; the page may answer a Cloudflare challenge to a plain client (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'talenthr',
    name: 'TalentHR',
    endpoint: (board) => 'https://jobs.talenthr.io/' + encodeURIComponent(board),
    boardUrl: (board) => 'https://jobs.talenthr.io/' + encodeURIComponent(board),
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public Next.js tenant listing includes position ids and slugs; detail pages provide full posting fields (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'talentbrew',
    name: 'TalentBrew',
    endpoint: (board) => 'https://' + board + '/search-jobs/results?CurrentPage=1&RecordsPerPage=100&ActiveFacetID=0&TotalContentResults=&Distance=50&RadiusUnitType=0&Keywords=&Location=&ShowRadius=False&IsPagination=False&CustomFacetName=&FacetTerm=&FacetType=0&SearchResultsModuleName=Search+Results&SortCriteria=0&SortDirection=0&SearchType=5&PostalCode=&ResultsType=0&fc=&fl=&fcf=&afc=&afl=&afcf=',
    boardUrl: (board) => 'https://' + board + '/search-jobs',
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public paginated search-results API returns job IDs; detail pages provide JobPosting JSON-LD (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'talentlyft',
    name: 'TalentLyft',
    endpoint: (board) => 'https://' + encodeURIComponent(board) + '.talentlyft.com/sitemap.xml',
    boardUrl: (board) => 'https://' + encodeURIComponent(board) + '.talentlyft.com/',
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public tenant sitemap enumerates job detail pages containing schema.org JobPosting data; robots.txt not checked locally (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'emply',
    name: 'Emply',
    endpoint: (board) => {
      const host = board.includes('.') ? board : board + '.career.emply.com';
      return 'https://' + host + '/api/integration/vacancy/get-page';
    },
    boardUrl: (board) => 'https://' + (board.includes('.') ? board : board + '.career.emply.com'),
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public paginated get-page API accepts an empty filters array and declares the total; robots.txt not checked locally (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'employmenthero',
    name: 'Employment Hero',
    endpoint: (board) => 'https://services.employmenthero.com/ats/api/v1/career_page/organisations/' + encodeURIComponent(board) + '/jobs?page_index=1&item_per_page=50',
    boardUrl: (board) => 'https://employmenthero.com/jobs/organisation/' + encodeURIComponent(board),
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public paginated organisation jobs API includes full posting bodies and declared total_items; robots.txt not checked locally (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'firefish',
    name: 'Firefish',
    endpoint: (board) => 'https://' + board + '/rss/adverts/latest.aspx',
    boardUrl: (board) => 'https://' + board + '/careers',
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public unpaginated RSS feed carries all open vacancies and structured job fields; tenant robots.txt not checked locally (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'appone',
    name: 'AppOne',
    endpoint: (board) => 'https://jobs.appone.com/api/portal/v1/companyjobposts/' + encodeURIComponent(board),
    boardUrl: (board) => 'https://jobs.appone.com/' + encodeURIComponent(board),
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public portal endpoint lists the most recent 100 postings; each posting body is in the public apply endpoint (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'workablemarketplace',
    name: 'Workable Marketplace',
    endpoint: (board) => 'https://jobs.workable.com/api/v1/companies/' + encodeURIComponent(board),
    boardUrl: (board) => 'https://jobs.workable.com/companies/' + encodeURIComponent(board),
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public paginated marketplace API covers company postings without a hosted widget board (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'pyjamahr',
    name: 'PyjamaHR',
    endpoint: (board) => 'https://api.pyjamahr.com/api/career/jobs/?company_slug=' + encodeURIComponent(board) + '&page=1',
    boardUrl: (board) => 'https://jobs.pyjamahr.com/' + encodeURIComponent(board),
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public paginated tenant API and detail endpoint expose the career-page postings (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'flatchr',
    name: 'Flatchr',
    endpoint: (board) => 'https://careers.flatchr.io/company/' + encodeURIComponent(board) + '.json',
    boardUrl: (board) => 'https://careers.flatchr.io/fr/company/' + encodeURIComponent(board),
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public unpaginated published-items JSON board; robots.txt not checked locally (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'beehire',
    name: 'Beehire',
    endpoint: (board) => 'https://app.beehire.com/users/getPublicCampaigns/' + encodeURIComponent(board),
    boardUrl: (board) => 'https://app.beehire.com/users/getPublicCampaigns/' + encodeURIComponent(board),
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public campaign API with localized posting bodies and invite links; robots.txt not checked locally (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'jobscore',
    name: 'JobScore',
    endpoint: (board) => 'https://careers.jobscore.com/jobs/' + encodeURIComponent(board) + '/feed.json?sort=date&limit=1000',
    boardUrl: (board) => 'https://careers.jobscore.com/careers/' + encodeURIComponent(board),
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public per-company feed.json returns the published postings; robots.txt not checked locally (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'quickin',
    name: 'Quickin',
    endpoint: (board) => 'https://api.quickin.io/public/accounts/' + encodeURIComponent(board),
    boardUrl: (board) => 'https://jobs.quickin.io/' + encodeURIComponent(board),
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public account lookup and page-counted jobs API with inline descriptions; robots.txt not checked locally (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'homerun',
    name: 'Homerun',
    endpoint: (board) => 'https://feed.homerun.co/' + encodeURIComponent(board),
    boardUrl: (board) => 'https://' + encodeURIComponent(board) + '.homerun.co/',
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public Atom feed provides all open postings with inline descriptions; tenant robots.txt was not reachable during local verification (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'peopleforce',
    name: 'PeopleForce',
    endpoint: (board) => {
      const [tenant = ''] = board.split('/');
      return 'https://' + encodeURIComponent(tenant) + '.peopleforce.io/careers?page=1';
    },
    boardUrl: (board) => 'https://' + encodeURIComponent(board) + '.peopleforce.io/careers',
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public tenant careers pages with pagination and posting details; tenant robots.txt was not reachable during local verification (checked 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'paycom',
    name: 'Paycom',
    // Доска — 32-значный ключ клиента; страница портала несёт JWT для API.
    endpoint: (board) => `${PAYCOM_PORTAL_BASE}/${board}/jobs/1`,
    boardUrl: (board) => `${PAYCOM_PORTAL_BASE}/${board}/career-page`,
    crawlPermission: 'robots_forbidden',
    robotsNote:
      'robots.txt хоста API разрешает только /api/ats/job-postings/ и /api/ats/company-name; список /api/ats/job-posting-previews/search под Disallow: / (CHOC — 11 вакансий, замер 2026-11-11, B646-5)',
    measuredAt: '2026-11-11',
  },
  {
    provider: 'geekhunter',
    name: 'GeekHunter',
    endpoint: (board) => 'https://www.geekhunter.com/pt/' + encodeURIComponent(board) + '/jobs',
    boardUrl: (board) => 'https://www.geekhunter.com/pt/' + encodeURIComponent(board) + '/jobs',
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public ItemList and JobPosting pages; robots.txt not checked locally (prepared 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'mindsight',
    name: 'Mindsight',
    endpoint: (board) => 'https://oportunidades.mindsight.com.br/' + encodeURIComponent(board),
    boardUrl: (board) => 'https://oportunidades.mindsight.com.br/' + encodeURIComponent(board),
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public Next.js careers page and posting details; robots.txt not checked locally (prepared 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'speedrun',
    name: 'Speedrun Talent Network',
    endpoint: (board) => 'https://speedrun-talent-network.com/api/v1/companies/' + encodeURIComponent(board) + '?source=openqareer',
    boardUrl: (board) => 'https://speedrun-talent-network.com/companies/' + encodeURIComponent(board),
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public company and job detail API; robots.txt not checked locally (prepared 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'seamlesshiring',
    name: 'SeamlessHiring',
    endpoint: (board) => 'https://' + encodeURIComponent(board) + '.seamlesshiring.com/v2/jobs/job-list?limit=100&page=1',
    boardUrl: (board) => 'https://' + encodeURIComponent(board) + '.seamlesshiring.com/',
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public paginated job-list API returns the full job catalog; robots.txt not checked locally (prepared 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'recruiter_co_kr',
    name: 'Recruiter.co.kr (Jobflex)',
    endpoint: (_board) => 'https://api-recruiter.recruiter.co.kr/position/v1/jobflex',
    boardUrl: (board) => 'https://' + encodeURIComponent(board),
    crawlPermission: 'allowed',
    robotsNote: 'FreeHire public keyless position API resolves the tenant from its prefix header and exposes posting details; robots.txt not checked locally (prepared 2026-12-06)',
    measuredAt: '2026-12-06',
  },
  {
    provider: 'deel',
    name: 'Deel',
    endpoint: (board) => `https://jobs.deel.com/${encodeURIComponent(board)}`,
    boardUrl: (board) => `https://jobs.deel.com/${encodeURIComponent(board)}`,
    crawlPermission: 'allowed',
    adapterReadiness: 'validated',
    robotsNote: 'OpenQareer verified robots.txt allows public board and /job-details/ paths; the exact reader collected 1 Algrano vacancy and 19 Zema Global vacancies without partial errors (checked 2026-12-07).',
    measuredAt: '2026-12-07',
  },
  {
    provider: 'hirebridge',
    name: 'HireBridge',
    endpoint: (board) => `https://hbapi.hirebridge.com/careercenter/v2/GetJobListings?cid=${encodeURIComponent(board)}&language=&nodesc=1`,
    boardUrl: (board) => `https://recruit.hirebridge.com/v3/CareerCenter/v2/?cid=${encodeURIComponent(board)}`,
    crawlPermission: 'allowed',
    adapterReadiness: 'pending',
    robotsNote: 'CareerCenter path is not disallowed on recruit.hirebridge.com; hbapi robots.txt returned 404. Exact tenant route still needs local endpoint validation (checked 2026-12-07).',
    measuredAt: '2026-12-07',
  },
  {
    provider: 'hireclick',
    name: 'HireClick',
    endpoint: (board) => `https://${encodeURIComponent(board)}.hireclick.com/api/Controllers/JobBoard/GetSettingsAndJobs`,
    boardUrl: (board) => `https://${encodeURIComponent(board)}.hireclick.com/jobboard/jobboard.aspx`,
    crawlPermission: 'allowed',
    adapterReadiness: 'validated',
    robotsNote: 'On 2026-12-08, 499 production tenant robots files allowed the listing, API and detail routes for OpenQareer with Crawl-delay: 10 seconds and no exceptions. The zomertrucks board returned HTTP 200 and the adapter parsed 4 live jobs.',
    measuredAt: '2026-12-08',
  },
  {
    provider: 'oorwin',
    name: 'Oorwin',
    endpoint: (_board) => 'https://api.oorwin.ai/api/v2/careers/getJobList',
    boardUrl: (board) => `https://${encodeURIComponent(board)}.oorwin.com/careers/`,
    crawlPermission: 'allowed',
    adapterReadiness: 'validated',
    blockedBoards: {
      krasanconsulting: 'The exact public API request returns HTTP 200 with success absent and "Invalid request! Please try again"; keep this board out of polling.',
    },
    minRequestIntervalMs: 1_000,
    robotsNote: 'On 2026-12-08, the shared api.oorwin.ai robots file returned HTTP 200 with no restrictions; 24 of 25 production tenant boards returned successful API responses, 23 with 2,707 live jobs total. The exact ZDA board returned 1 live job through the adapter. krasanconsulting is blocked separately.',
    measuredAt: '2026-12-08',
  },
  {
    provider: 'humanbit',
    name: 'HumanBit',
    endpoint: (board) => `https://jobs.humanbit.ai/${encodeURIComponent(board)}`,
    boardUrl: (board) => `https://jobs.humanbit.ai/${encodeURIComponent(board)}`,
    crawlPermission: 'allowed',
    adapterReadiness: 'pending',
    robotsNote: 'robots.txt allows public paths and disallows /dashboard/; FreeHire adapter reads the public board and job pages (checked 2026-12-07).',
    measuredAt: '2026-12-07',
  },
  {
    provider: 'scalis',
    name: 'Scalis',
    endpoint: (board) => `https://${encodeURIComponent(board)}.scalis.ai/jobs?page=1&limit=10&sortBy=SORT_BEST_MATCH`,
    boardUrl: (board) => `https://${encodeURIComponent(board)}.scalis.ai/jobs`,
    crawlPermission: 'allowed',
    adapterReadiness: 'pending',
    robotsNote: 'robots.txt allows /jobs and /job; only /api and application paths are disallowed. Adapter reads public RSC HTML (checked 2026-12-07).',
    measuredAt: '2026-12-07',
  },
  {
    provider: 'hrsmart',
    name: 'HRSmart',
    endpoint: (board) => `https://${board}/hrsmart/ats/JobSearch/viewAll`,
    boardUrl: (board) => `https://${board}/hrsmart/ats/JobSearch/viewAll`,
    crawlPermission: 'allowed',
    adapterReadiness: 'pending',
    robotsNote: 'Tenant host is part of the verified board slug; robots.txt must be checked on that exact host before activation.',
    measuredAt: '2026-12-07',
  },
  {
    provider: 'ismartrecruit',
    name: 'iSmartRecruit',
    endpoint: (board) => {
      const tenantId = `E7p${Buffer.from(board).toString('base64').replace(/=+$/g, '')}Q9e`;
      const query = new URLSearchParams({ tenantId, view: 'grid', col: '2', lang: 'en' });
      return `https://app.ismartrecruit.com/openJobWebsite?${query}`;
    },
    boardUrl: (board) => {
      const tenantId = `E7p${Buffer.from(board).toString('base64').replace(/=+$/g, '')}Q9e`;
      const query = new URLSearchParams({ tenantId, view: 'grid', col: '2', lang: 'en' });
      return `https://app.ismartrecruit.com/openJobWebsite?${query}`;
    },
    crawlPermission: 'allowed',
    adapterReadiness: 'validated',
    blockedBoards: {
      'caglobalint.com_8oi10y11uj': 'The current public tenant page returns HTTP 200 without job cards, and its staged FreeHire company page has no job links; keep this exact placement out of polling.',
      'inhousehiring.com_buavsm0umk': 'The current public tenant page returns HTTP 200 without job cards, and its staged FreeHire company page has no job links; keep this exact placement out of polling.',
    },
    robotsNote: 'OpenQareer port matches FreeHire’s public widget route and card/detail format; app.ismartrecruit.com robots.txt returned 404. FreeHire currently reports 6 healthy boards and 323 open jobs for the provider, while these two exact production tenants return no public cards and remain individually blocked (checked 2026-12-07).',
    measuredAt: '2026-12-07',
  },
  {
    provider: 'northstone',
    name: 'Northstone',
    endpoint: (board) => {
      const [host = '', section = ''] = board.split('/');
      return `https://${host}/${section}/`;
    },
    boardUrl: (board) => {
      const [host = '', section = ''] = board.split('/');
      return `https://${host}/${section}/`;
    },
    crawlPermission: 'allowed',
    adapterReadiness: 'pending',
    robotsNote: 'Each Northstone recruiting brand has its own host; robots.txt must be checked on the exact company host before activation.',
    measuredAt: '2026-12-07',
  },
  {
    provider: 'rapyd',
    name: 'Rapyd Careers',
    endpoint: (board) => `https://${board}/company/careers-search/`,
    boardUrl: (board) => `https://${board}/company/careers-search/`,
    crawlPermission: 'allowed',
    adapterReadiness: 'pending',
    robotsNote: 'www.rapyd.net robots.txt allows public career paths; only /wp-admin/ is disallowed (checked 2026-12-07).',
    measuredAt: '2026-12-07',
  },
  {
    provider: 'selfrecruit',
    name: 'SelfRecruit',
    endpoint: (board) => `https://${board}.selfrecruit.ge/vacancies/0`,
    boardUrl: (board) => `https://${board}.selfrecruit.ge/`,
    crawlPermission: 'allowed',
    adapterReadiness: 'pending',
    robotsNote: 'Exact tenant host needs robots.txt and TLS validation; apex selfrecruit.ge certificate did not match the host (checked 2026-12-07).',
    measuredAt: '2026-12-07',
  },
  {
    provider: 'huntflow',
    name: 'Huntflow',
    endpoint: (board) => `https://${encodeURIComponent(board)}.huntflow.io/_payload.json`,
    boardUrl: (board) => `https://${encodeURIComponent(board)}.huntflow.io/`,
    crawlPermission: 'allowed',
    adapterReadiness: 'validated',
    blockedBoards: {
      'alumnihub-career': 'The current public listing endpoint returns HTTP 404; keep this stale placement out of polling.',
      'tteam.global': 'The tenant redirects to olx_uz.global.huntflow.io, which conflicts with the directory company TTeam; do not poll until ownership is resolved.',
    },
    robotsNote: 'OpenQareer checked robots.txt rules for listing and detail paths on all current production tenants, then probed 19 current listing endpoints: 18 returned HTTP 200, 16 with postings; one detail route returned HTTP 200 with body and position fields. alumnihub-career is 404 and tteam.global redirects to a different tenant, so both exact boards remain blocked (checked 2026-12-07).',
    measuredAt: '2026-12-07',
  },
  {
    provider: 'intervieweb',
    name: 'Intervieweb',
    endpoint: (board) => `https://${encodeURIComponent(board)}/en/career`,
    boardUrl: (board) => `https://${encodeURIComponent(board)}/en/career`,
    crawlPermission: 'allowed',
    adapterReadiness: 'validated',
    robotsNote: 'On 2026-12-09, the robots-aware production reader allowed the exact coopaccento.intervieweb.it careers route and returned 15 jobs with partial=false. Robots is still checked per tenant at poll time.',
    measuredAt: '2026-12-09',
  },
  {
    provider: 'inploi',
    name: 'Inploi',
    endpoint: (_board) => 'https://api.inploi.com/search/results',
    boardUrl: (board) => `https://www.inploi.com/company/${encodeURIComponent(board)}/search`,
    crawlPermission: 'robots_forbidden',
    adapterReadiness: 'pending',
    robotsNote:
      'From eterapy-1 on 2026-12-08, both www.inploi.com/robots.txt and api.inploi.com/robots.txt returned HTTP 403. A resolved 14forty posting on jobs.compass-group.co.uk also returned HTTP 403 from robots.txt. Keep this Inploi adapter disabled; an employer-hosted source must be assessed separately.',
    measuredAt: '2026-12-08',
  },
  {
    provider: 'prospective',
    name: 'Prospective',
    endpoint: (board) => `https://ohws.prospective.ch/public/v1/medium/${encodeURIComponent(board)}/jobs?lang=de&limit=200&offset=0`,
    boardUrl: (_board) => '',
    crawlPermission: 'allowed',
    adapterReadiness: 'pending',
    robotsNote: 'robots.txt allows public paths. Medium ids do not encode the employer careers URL; source activation requires the company’s verified public careers URL (checked 2026-12-07).',
    measuredAt: '2026-12-07',
  },
  {
    provider: 'peoplesoft',
    name: 'Oracle PeopleSoft',
    endpoint: (board) => {
      const [host = '', site = '', portal = '', node = ''] = board.split('/');
      const path = [site, portal, node].map((part) => encodeURIComponent(part)).join('/');
      return `https://${host}/psc/${path}/c/HRS_HRAM_FL.HRS_CG_SEARCH_FL.GBL?Page=HRS_APP_SCHJOB_FL&Action=U&FOCUS=Applicant&SiteId=1`;
    },
    boardUrl: (board) => {
      const [host = '', site = '', portal = '', node = ''] = board.split('/');
      const path = [site, portal, node].map((part) => encodeURIComponent(part)).join('/');
      return `https://${host}/psc/${path}/c/HRS_HRAM_FL.HRS_CG_SEARCH_FL.GBL?Page=HRS_APP_SCHJOB_FL&Action=U&FOCUS=Applicant&SiteId=1`;
    },
    crawlPermission: 'allowed',
    adapterReadiness: 'pending',
    robotsNote: 'PeopleSoft careers pages are tenant-hosted and stateful; robots.txt must be checked on the exact company host before activation.',
    measuredAt: '2026-12-07',
  },
  {
    provider: 'recruitingsolutions',
    name: 'Recruiting Solutions Career Site Builder',
    endpoint: (_board) => 'https://production.api.recruiting-solutions.org/search',
    boardUrl: (_board) => '',
    crawlPermission: 'robots_forbidden',
    adapterReadiness: 'pending',
    robotsNote: 'robots.txt on production.api.recruiting-solutions.org disallows /; adapter remains prepared but disabled. The employer career page may be evaluated as a separate source (checked 2026-12-07).',
    measuredAt: '2026-12-07',
  },
  {
    provider: 'talentadore',
    name: 'TalentAdore Hire',
    endpoint: (board) => `https://ats.talentadore.com/positions/${encodeURIComponent(board)}/json?v=2`,
    boardUrl: (_board) => '',
    crawlPermission: 'allowed',
    adapterReadiness: 'pending',
    robotsNote: 'robots.txt allows /positions; it disallows /api and application-authorisation paths. Employer-facing careers URL must come from verified company provenance (checked 2026-12-07).',
    measuredAt: '2026-12-07',
  },
  {
    provider: 'vouch',
    name: 'Vouch Careers',
    endpoint: (board) => `https://vouch.careers/companies/${encodeURIComponent(board)}`,
    boardUrl: (board) => `https://vouch.careers/companies/${encodeURIComponent(board)}`,
    crawlPermission: 'allowed',
    adapterReadiness: 'pending',
    robotsNote: 'robots.txt allows public paths and disallows /profile; no current FreeHire tenant with a non-empty posting list has been verified.',
    measuredAt: '2026-12-07',
  },
  {
    provider: 'talentglade',
    name: 'Talentglade',
    endpoint: (board) => `https://${encodeURIComponent(board)}.talentglade.com/__careers?company_slug=${encodeURIComponent(board)}&type=jobs`,
    boardUrl: (board) => `https://${encodeURIComponent(board)}.talentglade.com/`,
    crawlPermission: 'unknown',
    adapterReadiness: 'pending',
    robotsNote: 'FreeHire documents a public tenant JSON feed, but its previously documented Phare tenant now returns Company not found; exact live tenant and robots policy are still required.',
    measuredAt: '2026-12-07',
  },
  {
    provider: 'itechart',
    name: 'iTechArt Careers',
    endpoint: (board) => `https://${board}/sitemap.xml`,
    boardUrl: (board) => `https://${board}/job-openings`,
    crawlPermission: 'unknown',
    adapterReadiness: 'pending',
    robotsNote: 'FreeHire upstream uses a public sitemap and JobPosting pages on the tenant host, but the currently configured host did not resolve during verification.',
    measuredAt: '2026-12-07',
  },
  {
    provider: 'apploi',
    name: 'Apploi Careers',
    endpoint: (board) => `https://api.apploi.com/v1/search/jobs/?language=en&source=company_profile_page&location_filter=0&page=1&teams=${encodeURIComponent(board)}`,
    boardUrl: (_board) => '',
    crawlPermission: 'unknown',
    adapterReadiness: 'pending',
    robotsNote: 'The public employer page on apply-jobs.apploi.com allows /jobs, but api.apploi.com/robots.txt returns 403 and its list endpoint returned 404 during validation. No source will be enabled until the full endpoint and permission are verified.',
    measuredAt: '2026-12-07',
  },
];

export const ATS_PROVIDERS: readonly AtsProviderContract[] = [
  ...CORE_ATS_PROVIDERS,
  ...EXTERNAL_ATS_PROVIDERS,
];

const CONTRACTS: Readonly<Record<AtsProvider, AtsProviderContract>> = Object.fromEntries(
  ATS_PROVIDERS.map((contract) => [contract.provider, contract]),
) as Record<AtsProvider, AtsProviderContract>;

const SOURCE_ID_PREFIX = 'ats-';

let talentcluePaceQueue: Promise<void> = Promise.resolve();
let talentclueNextRequestAt = 0;

export async function paceTalentclueRequest(options: {
  readonly sleep?: (ms: number) => Promise<void>;
  readonly now?: () => number;
} = {}): Promise<void> {
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const queued = talentcluePaceQueue.then(async () => {
    const delay = Math.max(0, talentclueNextRequestAt - now());
    if (delay > 0) await sleep(delay);
    talentclueNextRequestAt = now() + 10_000;
  });
  talentcluePaceQueue = queued.then(() => undefined, () => undefined);
  await queued;
}

export function atsBoardSourceId(provider: AtsProvider, board: string): string {
  const identity = provider === 'ukgready'
    ? board.split('/')[1] || board
    : provider === 'dayforce'
      ? board.split('/').slice(0, 2).join('/') || board
      : provider === 'gusto'
        ? /-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\.[a-z]+)?$/i.exec(board)?.[1]?.toLowerCase() || board
        : board;
  return `${SOURCE_ID_PREFIX}${provider}-${identity}`;
}

export interface AtsBoardRef {
  readonly provider: AtsProvider;
  readonly board: string;
}

/**
 * Слаг доски сам может содержать дефисы (`nova-labs`), поэтому разбор идёт от
 * известного провайдера, а не по первому дефису.
 */
export function parseAtsBoardSourceId(sourceId: string): AtsBoardRef | null {
  if (!sourceId.startsWith(SOURCE_ID_PREFIX)) return null;
  const rest = sourceId.slice(SOURCE_ID_PREFIX.length);
  for (const contract of ATS_PROVIDERS) {
    const head = `${contract.provider}-`;
    if (rest.startsWith(head)) {
      const board = rest.slice(head.length);
      return board.length > 0 ? { provider: contract.provider, board } : null;
    }
  }
  return null;
}

export function atsBoardContract(provider: AtsProvider): AtsProviderContract {
  return CONTRACTS[provider];
}

export function atsBoardEndpoint(provider: AtsProvider, board: string): string {
  return CONTRACTS[provider].endpoint(board);
}

export function hasAtsBoardAdapter(sourceId: string): boolean {
  return parseAtsBoardSourceId(sourceId) !== null;
}

export function normalizeAtsBoard(
  sourceId: string,
  payload: unknown,
  context: JsonAdapterContext,
): UnifiedVacancy[] {
  const ref = parseAtsBoardSourceId(sourceId);
  if (!ref) throw new Error(`vacancy_source_adapter_missing: ${sourceId}`);
  return READERS[ref.provider](payload, context, sourceId, ref.board).filter(isUsableVacancy);
}

type BoardReader = (
  payload: unknown,
  context: JsonAdapterContext,
  sourceId: string,
  board: string,
) => UnifiedVacancy[];

/** Имя работодателя: сначала то, что публикует сама доска, иначе — реестр. */
function employer(published: string, context: JsonAdapterContext, board: string): string {
  return published.trim() || context.sourceName?.trim() || board;
}

function readHtmlJsonLdBoard(
  payload: unknown,
  context: JsonAdapterContext,
  sourceId: string,
  board: string,
): UnifiedVacancy[] {
  return listOf(payload, asArray).map((item) => {
    const posting = record(item);
    const title = text(posting.title);
    return buildJsonVacancy({
      sourceId,
      context,
      externalId: text(posting.externalId) || text(posting.identifier),
      title,
      company: employer(text(posting.company), context, board),
      location: text(posting.location) || undefined,
      isRemote: posting.remote === true || /remote/i.test(text(posting.location)),
      description: text(posting.description) || title,
      skills: [],
      employmentType: text(posting.employmentType) || undefined,
      experienceLevel: text(posting.experienceLevel) || undefined,
      url: text(posting.url),
      publishedAt: fromLooseDate(posting.datePosted),
    });
  });
}

function readCommonAtsProvider(
  payload: unknown,
  context: JsonAdapterContext,
  sourceId: string,
  board: string,
): UnifiedVacancy[] {
  const rows = Array.isArray(payload)
    ? payload
    : asArray(record(payload).jobs) ?? asArray(record(payload).data) ?? [];
  return rows.map((item) => {
    const posting = record(item);
    const locationRecord = record(posting.location);
    const location =
      text(posting.location) ||
      placeOf(text(locationRecord.city), text(locationRecord.country)) ||
      undefined;
    const title = text(posting.title) || text(posting.name);
    const description = text(posting.description) || text(posting.descriptionText) || title;
    return buildJsonVacancy({
      sourceId,
      context,
      externalId:
        text(posting.externalId) ||
        text(posting.id) ||
        text(posting.jobId) ||
        text(posting.identifier),
      title,
      company:
        text(posting.company) ||
        text(posting.companyName) ||
        employer('', context, board),
      location,
      isRemote: posting.remote === true || /remote/i.test(location ?? ''),
      description: description || title,
      skills: [],
      employmentType:
        text(posting.employmentType) || text(posting.employment_type) || undefined,
      url: text(posting.url) || text(posting.jobUrl),
      publishedAt: fromLooseDate(
        text(posting.datePosted) || text(posting.publishedAt),
      ),
    });
  });
}

function homerunHtmlText(value: string): string {
  return cleanXmlText(value.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function readFirefish(
  payload: unknown,
  context: JsonAdapterContext,
  sourceId: string,
  board: string,
): UnifiedVacancy[] {
  const xml = typeof payload === 'string' ? payload : '';
  if (!/<rss(?:\s[^>]*)?>/i.test(xml)) throw new Error('firefish: RSS feed missing');
  const channel = /<channel(?:\s[^>]*)?>([\s\S]*?)<\/channel\s*>/i.exec(xml)?.[1];
  if (!channel) throw new Error('firefish: RSS channel missing');
  const seen = new Set<string>();
  const vacancies: UnifiedVacancy[] = [];
  for (const item of xmlTags(channel, 'item')) {
    const title = xmlTag(item, 'title');
    const rawUrl = xmlTag(item, 'link');
    const id = xmlTag(item, 'ffAdvert:ReferenceNumber') ||
      xmlTag(item, 'guid').split(/[/?#]/).filter(Boolean).pop() || '';
    if (!title || !rawUrl || !id || seen.has(id)) continue;
    let url = '';
    try {
      const candidate = new URL(rawUrl, 'https://' + board + '/');
      if (candidate.protocol !== 'https:') continue;
      url = candidate.toString();
    } catch {
      continue;
    }
    seen.add(id);
    const location = xmlTag(item, 'ffAdvert:LocationArea');
    const jobType = xmlTag(item, 'ffAdvert:JobType');
    const normalizedType = jobType.toLowerCase();
    const employmentType =
      /part[ -]?time/.test(normalizedType) ? 'part_time'
        : /contract|freelance|temporary|interim/.test(normalizedType) ? 'contract'
          : /permanent|full[ -]?time/.test(normalizedType) ? 'full_time'
            : undefined;
    vacancies.push(buildJsonVacancy({
      sourceId,
      context,
      externalId: id,
      title,
      company: employer('', context, board),
      location: location || undefined,
      isRemote: /remote/i.test(location) || /remote/i.test(jobType),
      description: xmlTag(item, 'description') || title,
      skills: [],
      employmentType,
      url,
      publishedAt: fromLooseDate(xmlTag(item, 'ffAdvert:PostedDate') || xmlTag(item, 'pubDate')),
    }));
  }
  return vacancies;
}

function readEarcu(
  payload: unknown,
  context: JsonAdapterContext,
  sourceId: string,
  board: string,
): UnifiedVacancy[] {
  const xml = typeof payload === 'string' ? payload : '';
  if (!/<rss(?:\s[^>]*)?>/i.test(xml)) throw new Error('earcu: RSS feed missing');
  const channel = /<channel(?:\s[^>]*)?>([\s\S]*?)<\/channel\s*>/i.exec(xml)?.[1];
  if (!channel) throw new Error('earcu: RSS channel missing');
  const seen = new Set<string>();
  const vacancies: UnifiedVacancy[] = [];
  for (const item of xmlTags(channel, 'item')) {
    const title = xmlTag(item, 'title').replace(/\s*\(\d+\)\s*$/, '').trim();
    const rawUrl = xmlTag(item, 'link');
    const description = xmlTag(item, 'description');
    if (!title || !rawUrl) continue;
    let url = '';
    let id = '';
    try {
      const candidate = new URL(rawUrl, 'https://' + board + '/');
      if (candidate.protocol !== 'https:' || candidate.hostname.toLowerCase() !== board.toLowerCase()) continue;
      url = candidate.toString();
      id = /\/(\d+)\/description\/?$/i.exec(candidate.pathname)?.[1] ?? '';
    } catch {
      continue;
    }
    id ||= xmlTag(item, 'guid').split(/[/?#]/).filter(Boolean).pop() ?? '';
    if (!id || seen.has(id)) continue;
    seen.add(id);
    vacancies.push(buildJsonVacancy({
      sourceId,
      context: { ...context, sourceUrl: 'https://' + board + '/jobs/rss' },
      externalId: id,
      title,
      company: employer('', context, board),
      location: undefined,
      isRemote: /remote/i.test(title + ' ' + description),
      description: description || title,
      skills: [],
      url,
      publishedAt: fromLooseDate(xmlTag(item, 'pubDate')) || context.observedAt,
    }));
  }
  return vacancies;
}

function readHroffice(
  payload: unknown,
  context: JsonAdapterContext,
  sourceId: string,
  board: string,
): UnifiedVacancy[] {
  const values = Array.isArray(payload) ? payload : [];
  const asRecord = (value: unknown): Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)
      ? value as Record<string, unknown>
      : {};
  const text = (value: unknown): string => typeof value === 'string' ? value.trim() : '';
  return values.flatMap((value) => {
    const row = asRecord(value);
    const externalId = text(row.externalId);
    const title = text(row.title);
    const url = text(row.url);
    if (!externalId || !title || !url) return [];
    const location = text(row.location);
    const description = text(row.description) || title;
    return [buildJsonVacancy({
      sourceId,
      context: { ...context, sourceUrl: 'https://' + board + '.inhroffice.com/api/nl/vacancies' },
      externalId,
      title,
      company: text(row.company) || context.sourceName || board,
      location: location || undefined,
      isRemote: /remote/i.test(location + ' ' + description),
      description,
      skills: [],
      url,
      publishedAt: fromLooseDate(text(row.datePosted)) || context.observedAt,
    })];
  });
}

function readHigherme(
  payload: unknown,
  context: JsonAdapterContext,
  sourceId: string,
  board: string,
): UnifiedVacancy[] {
  const values = Array.isArray(payload) ? payload : [];
  const asRecord = (value: unknown): Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)
      ? value as Record<string, unknown>
      : {};
  const text = (value: unknown): string => typeof value === 'string' ? value.trim() : '';
  return values.flatMap((value) => {
    const posting = asRecord(value);
    const id = text(posting.id);
    const attributes = asRecord(posting.attributes);
    if (!id || text(attributes.status).toLowerCase() !== 'published') return [];
    const relations = asRecord(posting.relations);
    const location = asRecord(relations.location);
    const brand = asRecord(asRecord(location.relations).brand);
    if (text(brand.id) !== board) throw new Error('higherme: brand filter did not match');
    const locationFields = asRecord(location.attributes);
    const state = asRecord(locationFields.state);
    const country = asRecord(locationFields.country);
    const place = [text(locationFields.city), text(state.name), text(country.name)].filter(Boolean).join(', ');
    const requirements = Array.isArray(attributes.requirements)
      ? attributes.requirements.map(text).filter(Boolean)
      : [];
    const description = [
      text(attributes.summary),
      requirements.length ? 'Requirements\n' + requirements.map((line) => '- ' + line).join('\n') : '',
      text(attributes.about) ? 'About\n' + text(attributes.about) : '',
    ].filter(Boolean).join('\n\n');
    const fullTime = attributes.full_time === true;
    const partTime = attributes.part_time === true;
    const employmentType = fullTime && !partTime ? 'full_time' : partTime && !fullTime ? 'part_time' : undefined;
    return [buildJsonVacancy({
      sourceId,
      context,
      externalId: id,
      title: text(attributes.title),
      company: context.sourceName || 'HigherMe',
      location: place || undefined,
      isRemote: /remote/i.test(place),
      description: description || text(attributes.title),
      skills: [],
      employmentType,
      url: 'https://app.higherme.com/jobs/' + encodeURIComponent(id),
      publishedAt: context.observedAt,
    })];
  });
}

function readVelorahr(
  payload: unknown,
  context: JsonAdapterContext,
  sourceId: string,
  board: string,
): UnifiedVacancy[] {
  const asRecord = (value: unknown): Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)
      ? value as Record<string, unknown>
      : {};
  const text = (value: unknown): string => typeof value === 'string' ? value.trim() : '';
  const root = asRecord(payload);
  const values = Array.isArray(root.data) ? root.data : [];
  return values.flatMap((value) => {
    const offer = asRecord(value);
    const rawId = offer.id;
    const id = typeof rawId === 'number' ? String(rawId) : text(rawId);
    const careerSiteId = offer.career_site_id;
    if (careerSiteId !== null && careerSiteId !== undefined && String(careerSiteId) !== board) return [];
    const title = text(offer.clean_title) || text(offer.title);
    const rawUrl = text(offer.offer_url);
    if (!id || !title || !rawUrl) return [];
    let url = '';
    try {
      const candidate = new URL(rawUrl);
      if (candidate.protocol !== 'https:' || !candidate.hostname.toLowerCase().endsWith('.career.velorahr.com')) return [];
      candidate.hash = '';
      url = candidate.toString();
    } catch {
      return [];
    }
    const city = text(offer.city);
    const province = text(offer.province);
    const country = text(offer.country);
    const location = [city, province, country].filter(Boolean).join(', ');
    const workMode = text(offer.work_mode);
    const contract = text(offer.contract_type).toLowerCase();
    const schedule = text(offer.work_schedule).toLowerCase();
    const employment = contract + ' ' + schedule;
    const employmentType =
      /intern|prácticas|pasantía/.test(employment) ? 'internship'
        : /media jornada|part[ -]?time/.test(employment) ? 'part_time'
          : /jornada completa|full[ -]?time/.test(employment) ? 'full_time'
            : /contract|temporary|fixed|temporal|eventual/.test(employment) ? 'contract'
              : undefined;
    const description = [text(offer.description_html), text(offer.requirements_html)].filter(Boolean).join('\n\n');
    return [buildJsonVacancy({
      sourceId,
      context,
      externalId: id,
      title,
      company: context.sourceName || 'Velora HR',
      location: location || undefined,
      isRemote: /remote|remoto|hibrid/i.test(workMode),
      description: description || title,
      skills: [],
      employmentType,
      url,
      publishedAt: fromLooseDate(text(offer.created_at)) || context.observedAt,
    })];
  });
}

function readFriendwork(
  payload: unknown,
  context: JsonAdapterContext,
  sourceId: string,
  board: string,
): UnifiedVacancy[] {
  const asRecord = (value: unknown): Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)
      ? value as Record<string, unknown>
      : {};
  const text = (value: unknown): string => typeof value === 'string' ? value.trim() : '';
  const currencyCodes: Record<number, string> = {
    0: 'RUB', 1: 'USD', 2: 'EUR', 3: 'UAH', 4: 'KZT', 5: 'BYN', 6: 'AED', 7: 'UZS',
  };
  const root = asRecord(payload);
  const company = text(asRecord(root.company).name) || context.sourceName || board;
  const publications = Array.isArray(root.publications) ? root.publications : [];
  const seen = new Set<string>();
  return publications.flatMap((raw) => {
    const posting = asRecord(raw);
    const rawId = posting.publishedJobId;
    const externalId = typeof rawId === 'number' ? String(rawId) : text(rawId);
    const title = text(posting.title);
    if (!/^[1-9][0-9]*$/.test(externalId) || !title || seen.has(externalId)) return [];
    seen.add(externalId);
    const fallbackUrl = 'https://jobs.friend.work/' + encodeURIComponent(board) + '/' + externalId;
    let url = fallbackUrl;
    const externalUrl = text(posting.externalPublicationUrl);
    if (externalUrl) {
      try {
        const candidate = new URL(externalUrl, 'https://jobs.friend.work');
        if (candidate.protocol === 'https:' && candidate.hostname.toLowerCase() === 'jobs.friend.work') {
          url = candidate.toString();
        }
      } catch {
        // Keep the canonical FriendWork posting URL.
      }
    }
    const workplaceType = text(posting.workplaceType);
    const location = text(posting.city) || text(posting.address);
    const employment = text(posting.employmentType);
    const employmentType =
      employment === 'Fulltime' ? 'full_time'
        : employment === 'Halftime' ? 'part_time'
          : employment === 'Internship' ? 'internship'
            : undefined;
    const from = salaryAmount(posting.salaryFrom);
    const to = salaryAmount(posting.salaryTo);
    const currency = currencyCodes[Number(posting.currency)] ?? '';
    const salary = from === undefined && to === undefined
      ? undefined
      : {
          ...(from !== undefined ? { from } : {}),
          ...(to !== undefined ? { to } : {}),
          ...(currency ? { currency } : {}),
          period: 'month' as const,
        };
    return [buildJsonVacancy({
      sourceId,
      context: { ...context, sourceUrl: 'https://api.friend.work/Publication/CareerPortal' },
      externalId,
      title,
      company,
      location: location || undefined,
      isRemote: /remote|hybrid/i.test(workplaceType + ' ' + location),
      salary,
      description: text(posting.description) || title,
      skills: [],
      employmentType,
      url,
      publishedAt: fromLooseDate(text(posting.publishDateTime) || text(posting.dateCreated)) || context.observedAt,
    })];
  });
}

function readHurma(
  payload: unknown,
  context: JsonAdapterContext,
  sourceId: string,
  board: string,
): UnifiedVacancy[] {
  const values = Array.isArray(payload) ? payload : [];
  const asRecord = (value: unknown): Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)
      ? value as Record<string, unknown>
      : {};
  const text = (value: unknown): string => typeof value === 'string' ? value.trim() : '';
  return values.flatMap((value) => {
    const row = asRecord(value);
    const id = text(row.externalId);
    const title = text(row.title);
    const url = text(row.url);
    if (!id || !title || !url) return [];
    const location = text(row.location);
    const workTypes = text(row.workTypes);
    const employmentType =
      /full[ -]?time/i.test(workTypes) ? 'full_time'
        : /part[ -]?time/i.test(workTypes) ? 'part_time'
          : /contract|freelance/i.test(workTypes) ? 'contract'
            : /intern/i.test(workTypes) ? 'internship'
              : undefined;
    return [buildJsonVacancy({
      sourceId,
      context: { ...context, sourceUrl: 'https://' + board + '.hurma.work/api/v1/public-vacancies' },
      externalId: id,
      title,
      company: text(row.company) || context.sourceName || board,
      location: location || undefined,
      isRemote: /remote|удален/i.test(location + ' ' + workTypes),
      description: text(row.description) || title,
      skills: [],
      employmentType,
      url,
      publishedAt: fromLooseDate(text(row.datePosted)) || context.observedAt,
    })];
  });
}

function readKenjo(
  payload: unknown,
  context: JsonAdapterContext,
  sourceId: string,
  board: string,
): UnifiedVacancy[] {
  const values = Array.isArray(payload) ? payload : [];
  const asRecord = (value: unknown): Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)
      ? value as Record<string, unknown>
      : {};
  const text = (value: unknown): string => typeof value === 'string' ? value.trim() : '';
  return values.flatMap((value) => {
    const row = asRecord(value);
    const id = text(row.externalId);
    const title = text(row.title);
    const url = text(row.url);
    if (!id || !title || !url) return [];
    const location = text(row.location);
    const employment = text(row.employmentType).toLowerCase();
    const employmentType =
      /full[ -]?time|vollzeit/.test(employment) ? 'full_time'
        : /part[ -]?time|teilzeit/.test(employment) ? 'part_time'
          : /freelance|temporary|befristet/.test(employment) ? 'contract'
            : undefined;
    return [buildJsonVacancy({
      sourceId,
      context: { ...context, sourceUrl: 'https://' + board + '.kenjo.io/api/controller/career-site/public/' + board + '/positions' },
      externalId: id,
      title,
      company: text(row.company) || context.sourceName || board,
      location: location || undefined,
      isRemote: /remote/i.test(location),
      description: text(row.description) || title,
      skills: [],
      employmentType,
      url,
      publishedAt: fromLooseDate(text(row.datePosted)) || context.observedAt,
    })];
  });
}

function readPolymer(
  payload: unknown,
  context: JsonAdapterContext,
  sourceId: string,
  board: string,
): UnifiedVacancy[] {
  const values = Array.isArray(payload) ? payload : [];
  const asRecord = (value: unknown): Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)
      ? value as Record<string, unknown>
      : {};
  const text = (value: unknown): string => typeof value === 'string' ? value.trim() : '';
  return values.flatMap((value) => {
    const row = asRecord(value);
    const id = typeof row.externalId === 'number' ? String(row.externalId) : text(row.externalId);
    const title = text(row.title);
    const url = text(row.url);
    if (!id || !title || !url) return [];
    const location = text(row.location);
    return [buildJsonVacancy({
      sourceId,
      context: { ...context, sourceUrl: 'https://api.polymer.co/v1/hire/organizations/' + board },
      externalId: id,
      title,
      company: text(row.company) || context.sourceName || board,
      location: location || undefined,
      isRemote: row.isRemote === true,
      description: text(row.description) || title,
      skills: [],
      employmentType: text(row.employmentType) || undefined,
      url,
      publishedAt: fromLooseDate(text(row.datePosted)) || context.observedAt,
    })];
  });
}

function readRecruitify(
  payload: unknown,
  context: JsonAdapterContext,
  sourceId: string,
  board: string,
): UnifiedVacancy[] {
  const values = Array.isArray(payload) ? payload : [];
  const asRecord = (value: unknown): Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)
      ? value as Record<string, unknown>
      : {};
  const text = (value: unknown): string => typeof value === 'string' ? value.trim() : '';
  return values.flatMap((value) => {
    const row = asRecord(value);
    const id = text(row.externalId);
    const title = text(row.title);
    const url = text(row.url);
    if (!id || !title || !url) return [];
    const location = text(row.location);
    return [buildJsonVacancy({
      sourceId,
      context: { ...context, sourceUrl: 'https://' + board + '.recruitify.ai/' },
      externalId: id,
      title,
      company: context.sourceName || board,
      location: location || undefined,
      isRemote: row.isRemote === true,
      description: text(row.description) || title,
      skills: [],
      url,
      publishedAt: fromLooseDate(text(row.datePosted)) || context.observedAt,
    })];
  });
}

function readWerecruit(
  payload: unknown,
  context: JsonAdapterContext,
  sourceId: string,
  board: string,
): UnifiedVacancy[] {
  const values = Array.isArray(payload) ? payload : [];
  const asRecord = (value: unknown): Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)
      ? value as Record<string, unknown>
      : {};
  const text = (value: unknown): string => typeof value === 'string' ? value.trim() : '';
  return values.flatMap((value) => {
    const row = asRecord(value);
    const id = text(row.externalId);
    const title = text(row.title);
    const url = text(row.url);
    if (!id || !title || !url) return [];
    const location = text(row.location);
    const time = text(row.employmentType).toLowerCase();
    const employmentType =
      /full[ -]?time/.test(time) ? 'full_time'
        : /part[ -]?time/.test(time) ? 'part_time'
          : undefined;
    return [buildJsonVacancy({
      sourceId,
      context: { ...context, sourceUrl: 'https://careers.werecruit.io/' + board },
      externalId: id,
      title,
      company: context.sourceName || board,
      location: location || undefined,
      isRemote: /remote|télétravail/i.test(location),
      description: text(row.description) || title,
      skills: [],
      employmentType,
      url,
      publishedAt: fromLooseDate(text(row.datePosted)) || context.observedAt,
    })];
  });
}

function readSenior(
  payload: unknown,
  context: JsonAdapterContext,
  sourceId: string,
  board: string,
): UnifiedVacancy[] {
  const values = Array.isArray(payload) ? payload : [];
  const asRecord = (value: unknown): Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)
      ? value as Record<string, unknown>
      : {};
  const text = (value: unknown): string => typeof value === 'string' ? value.trim() : '';
  return values.flatMap((value) => {
    const row = asRecord(value);
    const id = text(row.externalId);
    const title = text(row.title);
    const url = text(row.url);
    if (!id || !title || !url) return [];
    const location = text(row.location);
    const workMode = text(row.workMode).toLowerCase();
    return [buildJsonVacancy({
      sourceId,
      context: { ...context, sourceUrl: 'https://' + board + '.portaldetalentos.senior.com.br/' },
      externalId: id,
      title,
      company: context.sourceName || board,
      location: location || undefined,
      isRemote: workMode === 'remote',
      description: text(row.description) || title,
      skills: [],
      url,
      publishedAt: fromLooseDate(text(row.datePosted)) || context.observedAt,
    })];
  });
}

function readLoxo(
  payload: unknown,
  context: JsonAdapterContext,
  sourceId: string,
  board: string,
): UnifiedVacancy[] {
  const values = Array.isArray(payload) ? payload : [];
  const asRecord = (value: unknown): Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)
      ? value as Record<string, unknown>
      : {};
  const text = (value: unknown): string => typeof value === 'string' ? value.trim() : '';
  return values.flatMap((value) => {
    const row = asRecord(value);
    const id = text(row.externalId);
    const title = text(row.title);
    const url = text(row.url);
    if (!id || !title || !url) return [];
    const location = text(row.location);
    return [buildJsonVacancy({
      sourceId,
      context: { ...context, sourceUrl: 'https://' + board },
      externalId: id,
      title,
      company: text(row.company) || context.sourceName || board,
      location: location || undefined,
      isRemote: /remote/i.test(location),
      description: text(row.description) || title,
      skills: [],
      url,
      publishedAt: context.observedAt,
    })];
  });
}

function readHcsHiring(
  payload: unknown,
  context: JsonAdapterContext,
  sourceId: string,
  board: string,
): UnifiedVacancy[] {
  const values = Array.isArray(payload) ? payload : [];
  const asRecord = (value: unknown): Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)
      ? value as Record<string, unknown>
      : {};
  const text = (value: unknown): string => typeof value === 'string' ? value.trim() : '';
  return values.flatMap((value) => {
    const row = asRecord(value);
    const id = text(row.externalId);
    const title = text(row.title);
    const url = text(row.url);
    if (!id || !title || !url) return [];
    const location = text(row.location);
    return [buildJsonVacancy({
      sourceId,
      context: { ...context, sourceUrl: 'https://' + board + '.hcshiring.com/api/jobs' },
      externalId: id,
      title,
      company: context.sourceName || board,
      location: location || undefined,
      isRemote: row.isRemote === true || /remote/i.test(location),
      description: text(row.description) || title,
      skills: [],
      employmentType: text(row.employmentType) || undefined,
      url,
      publishedAt: fromLooseDate(text(row.datePosted)) || context.observedAt,
    })];
  });
}

function readMeincheckin(
  payload: unknown,
  context: JsonAdapterContext,
  sourceId: string,
  board: string,
): UnifiedVacancy[] {
  const values = Array.isArray(payload) ? payload : [];
  const asRecord = (value: unknown): Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)
      ? value as Record<string, unknown>
      : {};
  const text = (value: unknown): string => typeof value === 'string' ? value.trim() : '';
  return values.flatMap((value) => {
    const row = asRecord(value);
    const id = text(row.externalId);
    const title = text(row.title);
    const url = text(row.url);
    if (!id || !title || !url) return [];
    const location = text(row.location);
    return [buildJsonVacancy({
      sourceId,
      context: { ...context, sourceUrl: 'https://www.mein-check-in.de/' + board },
      externalId: id,
      title,
      company: text(row.company) || context.sourceName || board,
      location: location || undefined,
      isRemote: /remote|homeoffice|home office/i.test(location),
      description: text(row.description) || title,
      skills: [],
      employmentType: text(row.employmentType) || undefined,
      url,
      publishedAt: fromLooseDate(text(row.datePosted)) || context.observedAt,
    })];
  });
}

function readSpark(
  payload: unknown,
  context: JsonAdapterContext,
  sourceId: string,
  board: string,
): UnifiedVacancy[] {
  const values = Array.isArray(payload) ? payload : [];
  const asRecord = (value: unknown): Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)
      ? value as Record<string, unknown>
      : {};
  const text = (value: unknown): string => typeof value === 'string' ? value.trim() : '';
  return values.flatMap((value) => {
    const row = asRecord(value);
    const idRaw = row.externalId;
    const id = typeof idRaw === 'number' ? String(idRaw) : text(idRaw);
    const title = text(row.title);
    const url = text(row.url);
    if (!id || !title || !url) return [];
    const location = text(row.location);
    return [buildJsonVacancy({
      sourceId,
      context: { ...context, sourceUrl: 'https://hub.spark.work/api/jobOpenings' },
      externalId: id,
      title,
      company: context.sourceName || board,
      location: location || undefined,
      isRemote: row.isRemote === true,
      description: text(row.description) || title,
      skills: [],
      url,
      publishedAt: fromLooseDate(text(row.datePosted)) || context.observedAt,
    })];
  });
}

function readUmantis(
  payload: unknown,
  context: JsonAdapterContext,
  sourceId: string,
  board: string,
): UnifiedVacancy[] {
  const values = Array.isArray(payload) ? payload : [];
  const asRecord = (value: unknown): Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)
      ? value as Record<string, unknown>
      : {};
  const text = (value: unknown): string => typeof value === 'string' ? value.trim() : '';
  return values.flatMap((value) => {
    const row = asRecord(value);
    const id = text(row.externalId);
    const title = text(row.title);
    const url = text(row.url);
    if (!id || !title || !url) return [];
    const location = text(row.location);
    return [buildJsonVacancy({
      sourceId,
      context: { ...context, sourceUrl: 'https://' + board + '/Jobs/All' },
      externalId: id,
      title,
      company: context.sourceName || board,
      location: location || undefined,
      isRemote: /remote|homeoffice|home office/i.test(location),
      description: text(row.description) || title,
      skills: [],
      url,
      publishedAt: fromLooseDate(text(row.datePosted)) || context.observedAt,
    })];
  });
}

function readCvwarehouse(
  payload: unknown,
  context: JsonAdapterContext,
  sourceId: string,
  board: string,
): UnifiedVacancy[] {
  const values = Array.isArray(payload) ? payload : [];
  const asRecord = (value: unknown): Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)
      ? value as Record<string, unknown>
      : {};
  const text = (value: unknown): string => typeof value === 'string' ? value.trim() : '';
  return values.flatMap((value) => {
    const row = asRecord(value);
    const id = text(row.externalId);
    const title = text(row.title);
    const url = text(row.url);
    if (!id || !title || !url) return [];
    const location = text(row.location);
    return [buildJsonVacancy({
      sourceId,
      context: { ...context, sourceUrl: 'https://jobpage.cvwarehouse.com/?companyGuid=' + encodeURIComponent(board) },
      externalId: id,
      title,
      company: text(row.company) || context.sourceName || board,
      location: location || undefined,
      isRemote: /remote/i.test(location),
      description: text(row.description) || title,
      skills: [],
      employmentType: text(row.employmentType) || undefined,
      url,
      publishedAt: context.observedAt,
    })];
  });
}

function readPotok(
  payload: unknown,
  context: JsonAdapterContext,
  sourceId: string,
  board: string,
): UnifiedVacancy[] {
  const values = Array.isArray(payload) ? payload : [];
  const asRecord = (value: unknown): Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)
      ? value as Record<string, unknown>
      : {};
  const text = (value: unknown): string => typeof value === 'string' ? value.trim() : '';
  return values.flatMap((value) => {
    const row = asRecord(value);
    const id = text(row.externalId);
    const title = text(row.title);
    const url = text(row.url);
    if (!id || !title || !url) return [];
    const location = text(row.location);
    return [buildJsonVacancy({
      sourceId,
      context: { ...context, sourceUrl: 'https://' + board + '.potok.io/open/jobs/' },
      externalId: id,
      title,
      company: text(row.company) || context.sourceName || board,
      location: location || undefined,
      isRemote: row.isRemote === true || /remote/i.test(location),
      description: text(row.description) || title,
      skills: [],
      url,
      publishedAt: context.observedAt,
    })];
  });
}

function readIdealtraits(
  payload: unknown,
  context: JsonAdapterContext,
  sourceId: string,
  board: string,
): UnifiedVacancy[] {
  const values = Array.isArray(payload) ? payload : [];
  const asRecord = (value: unknown): Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)
      ? value as Record<string, unknown>
      : {};
  const text = (value: unknown): string => typeof value === 'string' ? value.trim() : '';
  return values.flatMap((value) => {
    const row = asRecord(value);
    const id = text(row.externalId);
    const title = text(row.title);
    const url = text(row.url);
    if (!id || !title || !url) return [];
    const location = text(row.location);
    return [buildJsonVacancy({
      sourceId,
      context: { ...context, sourceUrl: 'https://app.idealtraits.com/company/' + btoa(board) + '/careers' },
      externalId: id,
      title,
      company: context.sourceName || board,
      location: location || undefined,
      isRemote: row.isRemote === true || /remote/i.test(location),
      description: text(row.description) || title,
      skills: [],
      employmentType: text(row.employmentType) || undefined,
      url,
      publishedAt: fromLooseDate(text(row.datePosted)) || context.observedAt,
    })];
  });
}

function readRecrutei(
  payload: unknown,
  context: JsonAdapterContext,
  sourceId: string,
  board: string,
): UnifiedVacancy[] {
  const values = Array.isArray(payload) ? payload : [];
  const asRecord = (value: unknown): Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)
      ? value as Record<string, unknown>
      : {};
  const text = (value: unknown): string => typeof value === 'string' ? value.trim() : '';
  return values.flatMap((value) => {
    const row = asRecord(value);
    const id = text(row.externalId);
    const title = text(row.title);
    const url = text(row.url);
    if (!id || !title || !url) return [];
    const location = Array.isArray(row.location)
      ? row.location.map(text).filter(Boolean).join(', ')
      : text(row.location);
    const regime = text(row.employmentType).toLowerCase();
    const employmentType =
      /clt|full[ -]?time|tempo integral/.test(regime) ? 'full_time'
        : /part[ -]?time|meio período/.test(regime) ? 'part_time'
          : /freelance|pj|contract/.test(regime) ? 'contract'
            : /intern|estágio/.test(regime) ? 'internship'
              : undefined;
    return [buildJsonVacancy({
      sourceId,
      context: { ...context, sourceUrl: 'https://api.recrutei.com.br/api/v2/vacancies/per-departments/' + board },
      externalId: id,
      title,
      company: text(row.company) || context.sourceName || board,
      location: location || undefined,
      isRemote: /remote|remoto/i.test(location),
      description: text(row.description) || title,
      skills: [],
      employmentType,
      url,
      publishedAt: fromLooseDate(text(row.datePosted)) || context.observedAt,
    })];
  });
}

function readEpreselec(
  payload: unknown,
  context: JsonAdapterContext,
  sourceId: string,
  board: string,
): UnifiedVacancy[] {
  const values = Array.isArray(payload) ? payload : [];
  const asRecord = (value: unknown): Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)
      ? value as Record<string, unknown>
      : {};
  const text = (value: unknown): string => typeof value === 'string' ? value.trim() : '';
  return values.flatMap((value) => {
    const row = asRecord(value);
    const id = text(row.externalId);
    const title = text(row.title);
    const url = text(row.url);
    if (!id || !title || !url) return [];
    const location = text(row.location);
    return [buildJsonVacancy({
      sourceId,
      context: { ...context, sourceUrl: 'https://' + board + '.epreselec.com/Ofertas/Ofertas.aspx' },
      externalId: id,
      title,
      company: text(row.company) || context.sourceName || board,
      location: location || undefined,
      isRemote: /remote|teletrabajo/i.test(location),
      description: text(row.description) || title,
      skills: [],
      url,
      publishedAt: fromLooseDate(text(row.datePosted)) || context.observedAt,
    })];
  });
}

function readNjoyn(
  payload: unknown,
  context: JsonAdapterContext,
  sourceId: string,
  board: string,
): UnifiedVacancy[] {
  const values = Array.isArray(payload) ? payload : [];
  const asRecord = (value: unknown): Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)
      ? value as Record<string, unknown>
      : {};
  const text = (value: unknown): string => typeof value === 'string' ? value.trim() : '';
  return values.flatMap((value) => {
    const row = asRecord(value);
    const id = text(row.externalId);
    const title = text(row.title);
    const url = text(row.url);
    if (!id || !title || !url) return [];
    const location = text(row.location);
    return [buildJsonVacancy({
      sourceId,
      context: { ...context, sourceUrl: 'https://' + board },
      externalId: id,
      title,
      company: text(row.company) || context.sourceName || board,
      location: location || undefined,
      isRemote: row.isRemote === true || /remote/i.test(location),
      description: text(row.description) || title,
      skills: [],
      employmentType: text(row.employmentType) || undefined,
      url,
      publishedAt: fromLooseDate(text(row.datePosted)) || context.observedAt,
    })];
  });
}

function readTrinethire(
  payload: unknown,
  context: JsonAdapterContext,
  sourceId: string,
  board: string,
): UnifiedVacancy[] {
  const values = Array.isArray(payload) ? payload : [];
  const asRecord = (value: unknown): Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)
      ? value as Record<string, unknown>
      : {};
  const text = (value: unknown): string => typeof value === 'string' ? value.trim() : '';
  return values.flatMap((value) => {
    const row = asRecord(value);
    const id = text(row.externalId);
    const title = text(row.title);
    const url = text(row.url);
    if (!id || !title || !url) return [];
    const location = text(row.location);
    return [buildJsonVacancy({
      sourceId,
      context: { ...context, sourceUrl: 'https://app.trinethire.com/companies/' + board + '/jobs' },
      externalId: id,
      title,
      company: text(row.company) || context.sourceName || board,
      location: location || undefined,
      isRemote: row.isRemote === true || /remote/i.test(location),
      description: text(row.description) || title,
      skills: [],
      employmentType: text(row.employmentType) || undefined,
      url,
      publishedAt: context.observedAt,
    })];
  });
}

function readBrassring(
  payload: unknown,
  context: JsonAdapterContext,
  sourceId: string,
  board: string,
): UnifiedVacancy[] {
  const values = Array.isArray(payload) ? payload : [];
  const asRecord = (value: unknown): Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)
      ? value as Record<string, unknown>
      : {};
  const text = (value: unknown): string => typeof value === 'string' ? value.trim() : '';
  return values.flatMap((value) => {
    const row = asRecord(value);
    const id = text(row.externalId);
    const title = text(row.title);
    const url = text(row.url);
    if (!id || !title || !url) return [];
    const location = text(row.location);
    return [buildJsonVacancy({
      sourceId,
      context: { ...context, sourceUrl: 'https://' + board },
      externalId: id,
      title,
      company: text(row.company) || context.sourceName || board,
      location: location || undefined,
      isRemote: row.isRemote === true || /remote/i.test(location),
      description: text(row.description) || title,
      skills: [],
      url,
      publishedAt: context.observedAt,
    })];
  });
}

function readErecruiter(
  payload: unknown,
  context: JsonAdapterContext,
  sourceId: string,
  board: string,
): UnifiedVacancy[] {
  const values = Array.isArray(payload) ? payload : [];
  const asRecord = (value: unknown): Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)
      ? value as Record<string, unknown>
      : {};
  const text = (value: unknown): string => typeof value === 'string' ? value.trim() : '';
  return values.flatMap((value) => {
    const row = asRecord(value);
    const id = text(row.externalId);
    const title = text(row.title);
    const url = text(row.url);
    if (!id || !title || !url) return [];
    const location = text(row.location);
    return [buildJsonVacancy({
      sourceId,
      context: { ...context, sourceUrl: 'https://skk.erecruiter.pl/GetHtml.ashx?cfg=' + encodeURIComponent(board) },
      externalId: id,
      title,
      company: text(row.company) || context.sourceName || board,
      location: location || undefined,
      isRemote: /remote/i.test(location),
      description: text(row.description) || title,
      skills: [],
      url,
      publishedAt: fromLooseDate(text(row.datePosted)) || context.observedAt,
    })];
  });
}

function readFlatchr(
  payload: unknown,
  context: JsonAdapterContext,
  sourceId: string,
  board: string,
): UnifiedVacancy[] {
  return listOf(payload, (value) => asArray(record(value).items)).flatMap((item) => {
    const publication = record(item);
    const vacancy = record(publication.vacancy);
    if (publication.published !== true || text(publication.status).toLowerCase() !== 'published') return [];
    const id = text(vacancy.id);
    const slug = text(vacancy.slug);
    const title = text(vacancy.title);
    if (!id || !slug || !title) return [];
    const language = text(vacancy.language).toLowerCase().split('_')[0];
    const lang = language && /^[a-z]{2}$/.test(language) ? language : 'fr';
    const company = text(record(vacancy.company).name);
    const description = [
      text(vacancy.description),
      text(vacancy.mission),
      text(vacancy.profile),
    ].filter(Boolean).join('\n');
    const remote = text(vacancy.remote).toLowerCase();
    const contract = text(vacancy.contract_type).toLowerCase();
    const employmentType =
      ['freelance', 'cdd', 'interim', 'saisonnier', 'contractuel'].includes(contract)
        ? 'contract'
        : contract === 'stage'
          ? 'internship'
          : vacancy.partial === true
            ? 'part_time'
            : contract === 'cdi'
              ? 'full_time'
              : undefined;
    return [buildJsonVacancy({
      sourceId,
      context,
      externalId: id,
      title,
      company: employer(company, context, board),
      location: text(vacancy.addressFormatted) || undefined,
      isRemote: remote === 'fulltime',
      description: description || title,
      skills: [],
      employmentType,
      url: 'https://careers.flatchr.io/' + lang + '/company/' +
        encodeURIComponent(board) + '/vacancy/' + encodeURIComponent(slug) + '/',
      publishedAt: fromLooseDate(publication.created_at),
    })];
  });
}

function readBeehire(
  payload: unknown,
  context: JsonAdapterContext,
  sourceId: string,
  board: string,
): UnifiedVacancy[] {
  const seen = new Set<string>();
  return listOf(payload, (value) => asArray(record(value).campaigns)).flatMap((item) => {
    const job = record(item);
    const id = text(job._id) || text(job.id);
    const language = typeof job.language === 'number' ? String(job.language) : text(job.language);
    const localized = (value: unknown) => {
      const translations = record(value);
      return text(translations[language]) ||
        text(translations['0']) ||
        Object.keys(translations).sort().map((key) => text(translations[key])).find(Boolean) ||
        '';
    };
    const title = localized(job.title);
    if (!id || !title || seen.has(id)) return [];
    seen.add(id);
    const location = record(job.location);
    const locationText = text(location.name) ||
      [text(location.city), text(location.state), text(location.country)].filter(Boolean).join(', ');
    const details = record(record(job.details).contract);
    const remote = text(details.remote).toLowerCase();
    const kind = text(details.type).toLowerCase();
    const duration = text(details.duration).toLowerCase();
    const employmentType =
      ['contracttype_internship', 'contracttype_apprenticeship', 'contracttype_student'].includes(kind)
        ? 'internship'
        : ['contractduration_parttime', 'contractduration_10h', 'contractduration_20h'].includes(duration)
          ? 'part_time'
          : kind === 'contracttype_permanent' || duration === 'contractduration_fulltime'
            ? 'full_time'
            : ['contracttype_fixedterm', 'contracttype_freelance', 'contracttype_interim', 'contracttype_replacement'].includes(kind)
              ? 'contract'
              : undefined;
    const rawUrl = text(job.inviteLink);
    let url = '';
    try {
      if (rawUrl) {
        const candidate = new URL(rawUrl);
        if (candidate.protocol === 'https:' && candidate.hostname.toLowerCase() === 'app.beehire.com') {
          url = candidate.toString();
        }
      }
    } catch {
      url = '';
    }
    const inviteKey = text(job.inviteKey);
    if (!url && inviteKey) url = 'https://app.beehire.com/invite/' + encodeURIComponent(inviteKey);
    if (!url) return [];
    const description = localized(job.fullDescription) || localized(job.description) || title;
    return [buildJsonVacancy({
      sourceId,
      context,
      externalId: id,
      title,
      company: employer('', context, board),
      location: locationText || undefined,
      isRemote: remote === 'remotework_full' || remote === 'remotework_partial',
      description,
      skills: [],
      employmentType,
      url,
      publishedAt: fromLooseDate(job.createdAt),
    })];
  });
}

function readJobscore(
  payload: unknown,
  context: JsonAdapterContext,
  sourceId: string,
  board: string,
): UnifiedVacancy[] {
  const feed = record(payload);
  const feedCompany = text(feed.company_name);
  return listOf(payload, (value) => asArray(record(value).jobs)).flatMap((item) => {
    const job = record(item);
    const id = text(job.id);
    const title = text(job.title);
    if (!id || !title) return [];
    const city = text(job.city);
    const state = text(job.state);
    const country = text(job.country);
    const location = [city, state].filter(Boolean).join(', ') || country || text(job.location);
    const remote = text(job.remote).trim().toLowerCase();
    return [buildJsonVacancy({
      sourceId,
      context,
      externalId: id,
      title,
      company: employer(feedCompany, context, board),
      location: location || undefined,
      isRemote: remote.startsWith('yes'),
      description: text(job.description) || title,
      skills: [],
      employmentType: text(job.job_type) || undefined,
      experienceLevel: text(job.experience_level) || undefined,
      url: text(job.detail_url),
      publishedAt: fromLooseDate(job.opened_date),
    })];
  });
}

function readLikeit(
  payload: unknown,
  context: JsonAdapterContext,
  sourceId: string,
  board: string,
): UnifiedVacancy[] {
  const xml = typeof payload === 'string' ? payload : '';
  const channel = /<channel(?:\s[^>]*)?>([\s\S]*?)<\/channel\s*>/i.exec(xml)?.[1];
  if (!/<rss(?:\s[^>]*)?>/i.test(xml) || !channel) throw new Error('likeit: RSS channel missing');
  const seen = new Set<string>();
  const vacancies: UnifiedVacancy[] = [];
  for (const item of xmlTags(channel, 'item')) {
    const title = xmlTag(item, 'title');
    const rawUrl = xmlTag(item, 'link');
    let url = '';
    let id = '';
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== 'https:' || parsed.hostname.toLowerCase() !== board.toLowerCase() + '.likeit.fi') continue;
      id = parsed.searchParams.get('id')?.trim() ?? '';
      url = parsed.toString();
    } catch {
      continue;
    }
    if (!title || !id || seen.has(id)) continue;
    seen.add(id);
    const location = xmlTag(item, 'category');
    vacancies.push(buildJsonVacancy({
      sourceId,
      context,
      externalId: id,
      title,
      company: employer('', context, board),
      location: location || undefined,
      isRemote: /remote/i.test(location),
      description: xmlTag(item, 'description') || title,
      skills: [],
      url,
      publishedAt: fromLooseDate(xmlTag(item, 'date') || xmlTag(item, 'pubDate')),
    }));
  }
  return vacancies;
}

function readHomerun(
  payload: unknown,
  context: JsonAdapterContext,
  sourceId: string,
  board: string,
): UnifiedVacancy[] {
  const xml = typeof payload === 'string' ? payload : '';
  if (!/<feed(?:\s[^>]*)?>/i.test(xml)) throw new Error('homerun: Atom feed missing');
  const seen = new Set<string>();
  const vacancies: UnifiedVacancy[] = [];
  for (const entry of xmlTags(xml, 'entry')) {
    const title = xmlTag(entry, 'title');
    let alternate = '';
    for (const match of entry.matchAll(/<link\b([^>]*)\/?>/gi)) {
      const attributes = match[1] ?? '';
      const rel = /\brel\s*=\s*["']([^"']+)["']/i.exec(attributes)?.[1]?.toLowerCase();
      const href = /\bhref\s*=\s*["']([^"']+)["']/i.exec(attributes)?.[1]?.replace(/&amp;/gi, '&') ?? '';
      if (href && (!rel || rel === 'alternate')) {
        alternate = href;
        break;
      }
    }
    const rawId = xmlTag(entry, 'id');
    let url = '';
    try {
      if (!alternate) continue;
      url = new URL(alternate, 'https://feed.homerun.co/').toString();
    } catch {
      continue;
    }
    const id = rawId || url;
    if (!title || !id || !/^https:\/\//i.test(url) || seen.has(id)) continue;
    seen.add(id);
    const location = homerunHtmlText(xmlTag(entry, 'location'));
    const type = homerunHtmlText(xmlTag(entry, 'type'));
    const description = homerunHtmlText(
      xmlTag(entry, 'content') || xmlTag(entry, 'description') || xmlTag(entry, 'summary'),
    );
    vacancies.push(buildJsonVacancy({
      sourceId,
      context,
      externalId: id,
      title,
      company: employer('', context, board),
      location: location || undefined,
      isRemote: /remote/i.test(location) || /remote/i.test(type),
      description: description || title,
      skills: [],
      employmentType: type || undefined,
      url,
      publishedAt: fromLooseDate(xmlTag(entry, 'updated')),
    }));
  }
  return vacancies;
}

function readTaleobe(
  payload: unknown,
  context: JsonAdapterContext,
  sourceId: string,
  board: string,
): UnifiedVacancy[] {
  const xml = typeof payload === 'string' ? payload : '';
  const channel = /<channel(?:\s[^>]*)?>([\s\S]*?)<\/channel\s*>/i.exec(xml)?.[1];
  if (!/<rss(?:\s[^>]*)?>/i.test(xml) || !channel) throw new Error('taleobe: RSS channel missing');
  const seen = new Set<string>();
  const vacancies: UnifiedVacancy[] = [];
  for (const item of xmlTags(channel, 'item')) {
    const title = xmlTag(item, 'title');
    const rawUrl = xmlTag(item, 'link');
    let url = '';
    let id = xmlTag(item, 'taleo:reqId');
    try {
      const parsed = new URL(rawUrl);
      const org = board.split(':')[0]?.toUpperCase() ?? '';
      const cws = board.split(':')[1] ?? '';
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        url = parsed.toString().replace(/^http:/i, 'https:');
        if (!id && parsed.searchParams.get('org')?.toUpperCase() === org && parsed.searchParams.get('cws') === cws) {
          id = parsed.searchParams.get('rid') ?? '';
        }
      }
    } catch {
      continue;
    }
    if (!title || !id || !url || seen.has(id)) continue;
    seen.add(id);
    const location = xmlTag(item, 'taleo:location') || [
      xmlTag(item, 'taleo:locationCity'),
      xmlTag(item, 'taleo:locationState'),
    ].filter(Boolean).join(', ');
    const description = xmlTag(item, 'taleo:html-description') || xmlTag(item, 'description');
    vacancies.push(buildJsonVacancy({
      sourceId,
      context,
      externalId: id,
      title,
      company: employer('', context, board),
      location: location || undefined,
      isRemote: /remote/i.test(location),
      description: description || title,
      skills: [],
      url,
      publishedAt: fromLooseDate(xmlTag(item, 'pubDate')),
    }));
  }
  return vacancies;
}

function readCoveto(
  payload: unknown,
  context: JsonAdapterContext,
  sourceId: string,
  board: string,
): UnifiedVacancy[] {
  const xml = typeof payload === 'string' ? payload : '';
  const channel = /<channel(?:\s[^>]*)?>([\s\S]*?)<\/channel\s*>/i.exec(xml)?.[1];
  if (!channel) return [];

  const vacancies: UnifiedVacancy[] = [];
  const seen = new Set<string>();
  for (const match of channel.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item\s*>/gi)) {
    const item = match[1] ?? '';
    const title = xmlTag(item, 'title');
    if (!title || /initiativ/i.test(title)) continue;

    const rawUrl = xmlTag(item, 'link');
    let url = '';
    try {
      url = new URL(rawUrl, 'https://' + board + '.coveto.de/').toString();
    } catch {
      continue;
    }
    const guidPath = xmlTag(item, 'guid').split(/[?#]/, 1)[0] ?? '';
    const urlPath = url.split(/[?#]/, 1)[0] ?? url;
    const externalId =
      /job-id-(\d+)\.html$/i.exec(guidPath)?.[1] ??
      /-(\d+)\.html$/i.exec(urlPath)?.[1] ??
      '';
    if (!externalId || !/^https?:\/\//i.test(url) || seen.has(externalId)) continue;
    seen.add(externalId);

    vacancies.push(
      buildJsonVacancy({
        sourceId,
        context,
        externalId,
        title,
        company: employer('', context, board),
        location: undefined,
        isRemote: false,
        description: xmlTag(item, 'description') || title,
        skills: [],
        url,
        publishedAt: fromLooseDate(xmlTag(item, 'pubDate')),
      }),
    );
  }
  return vacancies;
}

const pendingAtsReader = (provider: AtsProvider): BoardReader => () => {
  throw new Error(`ats_adapter_not_validated: ${provider}`);
};

const READERS: Readonly<Record<AtsProvider, BoardReader>> = {
  cleverstaff: readHtmlJsonLdBoard,
  gr8people: readHtmlJsonLdBoard,
  greythr: readHtmlJsonLdBoard,
  greenhouse: (payload, context, sourceId, board) =>
    listOf(payload, (value) => asArray(record(value).jobs)).map((item) => {
      const job = record(item);
      const offices = asArray(job.offices);
      const officeLocation = firstOf(
        offices?.map((off) => text(record(off).location) || text(record(off).name)),
      );
      const location = text(record(job.location).name) || officeLocation || undefined;
      const departments =
        asArray(job.departments)
          ?.map((dept) => text(record(dept).name))
          .filter(Boolean) ?? [];
      return buildJsonVacancy({
        sourceId,
        context,
        externalId: text(job.id),
        title: text(job.title),
        company: employer(text(job.company_name), context, board),
        location,
        isRemote: /\bremote\b/i.test(location ?? ''),
        description: text(job.content) || text(job.title),
        skills: departments,
        url: text(job.absolute_url),
        publishedAt: fromIso(job.updated_at ?? job.first_published),
      });
    }),

  lever: (payload, context, sourceId, board) =>
    listOf(payload, asArray).map((item) => {
      const job = record(item);
      const categories = record(job.categories);
      return buildJsonVacancy({
        sourceId,
        context,
        externalId: text(job.id),
        title: text(job.text),
        company: employer('', context, board),
        location: text(categories.location) || undefined,
        isRemote: text(job.workplaceType).toLowerCase() === 'remote',
        description: leverText(job),
        skills: [],
        employmentType: text(categories.commitment) || undefined,
        salary: leverSalary(job.salaryRange),
        url: text(job.hostedUrl) || text(job.applyUrl),
        publishedAt: fromEpochMilliseconds(job.createdAt),
      });
    }),

  ashbygraphql: readHtmlJsonLdBoard,
  ashby: (payload, context, sourceId, board) =>
    listOf(payload, (value) => asArray(record(value).jobs))
      .filter((item) => record(item).isListed !== false)
      .map((item) => {
        const job = record(item);
        return buildJsonVacancy({
          sourceId,
          context,
          externalId: text(job.id),
          title: text(job.title),
          company: employer('', context, board),
          location: text(job.location) || undefined,
          isRemote: job.isRemote === true,
          description: text(job.descriptionPlain) || text(job.descriptionHtml) || text(job.title),
          skills: [],
          employmentType: text(job.employmentType) || undefined,
          url: text(job.jobUrl) || text(job.applyUrl),
          publishedAt: fromIso(job.publishedAt),
        });
      }),

  workablemarketplace: readHtmlJsonLdBoard,
  workable: (payload, context, sourceId, board) => {
    const account = record(payload);
    const accountName = text(account.name);
    return listOf(payload, (value) => asArray(record(value).jobs)).map((item) => {
      const job = record(item);
      const descParts = [text(job.description), text(job.requirements), text(job.benefits)].filter(Boolean);
      return buildJsonVacancy({
        sourceId,
        context,
        externalId: text(job.shortcode),
        title: text(job.title),
        company: employer(accountName, context, board),
        location: placeOf(text(job.city), text(job.country)),
        isRemote: job.telecommuting === true,
        description: descParts.join('\n\n') || text(job.title),
        skills: [],
        employmentType: text(job.employment_type) || undefined,
        experienceLevel: text(job.experience) || undefined,
        url: text(job.url) || text(job.shortlink),
        publishedAt: fromLooseDate(job.published_on ?? job.created_at),
      });
    });
  },

  recruitee: (payload, context, sourceId, board) =>
    listOf(payload, (value) => asArray(record(value).offers)).map((item) => {
      const offer = record(item);
      return buildJsonVacancy({
        sourceId,
        context,
        externalId: text(offer.id),
        title: text(offer.title),
        company: employer(text(offer.company_name), context, board),
        location: text(offer.location) || placeOf(text(offer.city), text(offer.country)),
        isRemote: offer.remote === true,
        description: text(offer.description) || text(offer.title),
        skills: [],
        salary: recruiteeSalary(offer.salary),
        url: text(offer.careers_url) || text(offer.careers_apply_url),
        publishedAt: fromLooseDate(offer.published_at ?? offer.created_at),
      });
    }),

  smartrecruiters: (payload, context, sourceId, board) =>
    listOf(payload, (value) => asArray(record(value).content)).map((item) => {
      const posting = record(item);
      const location = record(posting.location);
      const id = text(posting.id);
      return buildJsonVacancy({
        sourceId,
        context,
        externalId: id,
        title: text(posting.name),
        company: employer(text(record(posting.company).name), context, board),
        location: text(location.fullLocation) || text(location.city) || undefined,
        isRemote: location.remote === true,
        description: text(posting.name),
        skills: [],
        employmentType: text(record(posting.typeOfEmployment).label) || undefined,
        experienceLevel: text(record(posting.experienceLevel).label) || undefined,
        url: `https://jobs.smartrecruiters.com/${board}/${id}`,
        publishedAt: fromIso(posting.releasedDate),
      });
    }),

  breezy: (payload, context, sourceId, board) =>
    listOf(payload, (value) => asArray(value) ?? asArray(record(value).jobs)).map((item) => {
      const job = record(item);
      const loc = record(job.location);
      const location = text(job.location) || text(loc.name) || placeOf(text(loc.city), text(loc.country)) || undefined;
      const isRemote =
        loc.is_remote === true ||
        job.is_remote === true ||
        job.telecommuting === true ||
        /\bremote\b/i.test(location ?? '');
      const typeRecord = record(job.type);
      const employmentType = text(typeRecord.name) || text(job.type) || undefined;
      const id = text(job.id);
      return buildJsonVacancy({
        sourceId,
        context,
        externalId: id,
        title: text(job.name) || text(job.title),
        company: employer(text(record(job.company).name) || text(job.company), context, board),
        location,
        isRemote,
        description: text(job.description) || text(job.description_plain) || text(job.name) || text(job.title),
        skills: [],
        employmentType,
        url: text(job.url) || `https://${board}.breezy.hr/p/${id}`,
        publishedAt: fromLooseDate(job.published_date ?? job.published_at ?? job.updated_at ?? job.created_at),
      });
    }),

  pinpoint: (payload, context, sourceId, board) =>
    listOf(payload, (value) => asArray(record(value).data) ?? asArray(value)).map((item) => {
      const job = record(item);
      const loc = record(job.location);
      const location = text(job.location) || text(loc.name) || placeOf(text(loc.city), text(loc.country)) || undefined;
      const isRemote =
        loc.remote === true ||
        loc.is_remote === true ||
        job.is_remote === true ||
        /\bremote\b/i.test(location ?? '');
      const typeRecord = record(job.employment_type);
      const employmentType =
        text(typeRecord.name) ||
        text(job.employment_type) ||
        text(record(job.type).name) ||
        text(job.type) ||
        undefined;
      const id = text(job.id);
      return buildJsonVacancy({
        sourceId,
        context,
        externalId: id,
        title: text(job.title) || text(job.name),
        company: employer(text(record(job.company).name) || text(job.company), context, board),
        location,
        isRemote,
        description: text(job.description) || text(job.description_plain) || text(job.title) || text(job.name),
        skills: [],
        employmentType,
        url: text(job.url) || text(job.job_url) || `https://${board}.pinpointhq.com/postings/${id}`,
        publishedAt: fromLooseDate(job.published_at ?? job.created_at ?? job.updated_at),
      });
    }),

  gem: readGemBoard,
  rippling: readRipplingBoard,
  avature: readAvatureBoard,
  mokahr: readMokaHRBoard,

  bamboohr: readBamboohr,
  adpmyjobs: (payload, context, sourceId, board) =>
    listOf(payload, (value) => asArray(record(value).jobRequisitions) ?? asArray(value)).map((item) => {
      const job = record(item);
      const locations = asArray(job.requisitionLocations) ?? [];
      const location = [...new Set(locations.map((value) => {
        const address = record(record(value).address);
        const country = record(address.country);
        const region = record(address.countrySubdivisionLevel1);
        return [text(address.cityName), text(region.longName), text(country.longName)].filter(Boolean).join(', ');
      }).filter(Boolean))].join('; ');
      const title = text(job.jobTitle);
      return buildJsonVacancy({
        sourceId,
        context,
        externalId: text(job.reqId),
        title,
        company: employer('', context, board),
        location: location || undefined,
        isRemote: /remote/i.test(location),
        description: text(job.jobDescription) || title,
        skills: [],
        employmentType: text(job.employmentType) || undefined,
        url: text(job.url),
        publishedAt: fromIso(job.postingDate),
      });
    }),
  adp: (payload, context, sourceId, board) =>
    listOf(payload, (value) => asArray(record(value).jobRequisitions) ?? asArray(value)).map((item) => {
      const job = record(item);
      const id = text(job.itemID);
      const title = text(job.requisitionTitle);
      const locations = asArray(job.requisitionLocations) ?? [];
      const location = firstOf(locations.map((value) => text(record(record(value).nameCode).shortName)));
      const [cid, ccId] = board.split(':');
      const url = text(job.url) ||
        `https://workforcenow.adp.com/mascsr/default/mdf/recruitment/recruitment.html?cid=${encodeURIComponent(cid ?? '')}&ccId=${encodeURIComponent(ccId ?? '')}&jobId=${encodeURIComponent(id)}&lang=en_US`;
      return buildJsonVacancy({
        sourceId,
        context,
        externalId: id,
        title,
        company: employer('', context, board),
        location,
        isRemote: /remote/i.test(location ?? ''),
        description: text(job.fullDescription) || text(job.requisitionDescription) || title,
        fullDescription: text(job.fullDescription) || undefined,
        skills: [],
        url,
        publishedAt: fromLooseDate(job.postDate),
      });
    }),

  isolvedhire: readHtmlJsonLdBoard,
  inhire: readHtmlJsonLdBoard,
  applicantpro: readHtmlJsonLdBoard,

  ukgready: (payload, context, sourceId, board) =>
    listOf(payload, (value) => asArray(record(value).job_requisitions) ?? asArray(value)).map((item) => {
      const job = record(item);
      const id = text(job.id);
      const title = text(job.job_title);
      const location = placeOf(
        text(record(job.location).city),
        [text(record(job.location).state), text(record(job.location).country)].filter(Boolean).join(', '),
      );
      return buildJsonVacancy({
        sourceId,
        context,
        externalId: id,
        title,
        company: employer('', context, board),
        location,
        isRemote: job.is_remote_job === true,
        description: text(job.job_description) || title,
        fullDescription: text(job.fullDescription) || undefined,
        skills: [],
        employmentType: text(record(job.employee_type).name) || undefined,
        url: text(job.url),
        publishedAt: fromLooseDate(job.publishedAt),
      });
    }),

  ukg: (payload, context, sourceId, board) =>
    listOf(payload, (value) => asArray(record(value).opportunities) ?? asArray(value)).map((item) => {
      const job = record(item);
      const id = text(job.Id);
      const title = text(job.Title);
      const locations = asArray(job.Locations) ?? [];
      const location = firstOf(locations.map((value) => {
        const place = record(value);
        const address = record(place.Address);
        return (
          text(place.LocalizedName) ||
          placeOf(
            text(address.City),
            [text(record(address.State).Name), text(record(address.Country).Name)].filter(Boolean).join(', '),
          )
        );
      }));
      const workplaceType = Number(job.JobLocationType);
      return buildJsonVacancy({
        sourceId,
        context,
        externalId: id,
        title,
        company: employer('', context, board),
        location,
        isRemote: workplaceType === 2 || /remote/i.test(location ?? ''),
        description: text(job.fullDescription) || text(job.BriefDescription) || title,
        fullDescription: text(job.fullDescription) || undefined,
        skills: [],
        employmentType: text(job.employmentType) || undefined,
        url: text(job.url),
        publishedAt: fromLooseDate(job.PostedDate),
      });
    }),


  concludis: readHtmlJsonLdBoard,
  clinch: readHtmlJsonLdBoard,
  careerplug: readHtmlJsonLdBoard,

  jazzhr: readHtmlJsonLdBoard,

  betterteam: readHtmlJsonLdBoard,


  manatal: (payload, context, sourceId, board) =>
    listOf(payload, (value) => asArray(record(value).results) ?? asArray(value)).map((item) => {
      const job = record(item);
      const id = text(job.hash);
      const title = text(job.position_name);
      const location =
        text(job.location_display) ||
        placeOf(text(job.city), [text(job.state), text(job.country)].filter(Boolean).join(', '));
      const contract = text(job.contract_details).toLowerCase();
      const employmentType =
        contract === 'full_time' || contract === 'part_time' || contract === 'internship'
          ? contract
          : ['contract', 'temporary', 'freelance'].includes(contract)
            ? 'contract'
            : undefined;
      return buildJsonVacancy({
        sourceId,
        context,
        externalId: id,
        title,
        company: employer('', context, board),
        location,
        isRemote: job.is_remote === true || /remote/i.test(location ?? ''),
        description: text(job.description) || title,
        skills: [],
        employmentType,
        url: `https://www.careers-page.com/${encodeURIComponent(board)}/job/${encodeURIComponent(id)}`,
        publishedAt: fromLooseDate(undefined),
      });
    }),

  pageup: readHtmlJsonLdBoard,
  tenstreet: readHtmlJsonLdBoard,
  darwinbox: readHtmlJsonLdBoard,
  dvinci: readHtmlJsonLdBoard,
  traffit: readHtmlJsonLdBoard,

  hireology: (payload, context, sourceId, board) =>
    listOf(payload, (value) => asArray(record(value).data)).flatMap((item) => {
      const job = record(item);
      const attributes = record(job.attributes);
      if (text(attributes.status).toLowerCase() !== 'open') return [];
      const id = text(job.id);
      const title = text(attributes.name);
      const locations = asArray(attributes.locations)?.map((value) => text(value)).filter(Boolean) ?? [];
      return [
        buildJsonVacancy({
          sourceId,
          context,
          externalId: id,
          title,
          company: employer('', context, board),
          location: locations.join(', ') || undefined,
          isRemote: attributes.remote === true || locations.some((location) => /\bremote\b/i.test(location)),
          description: text(attributes['job-description']) || title,
          skills: [],
          url: text(attributes['career-site-url']) || `https://careers.hireology.com/${board}/${id}/description`,
          publishedAt: fromLooseDate(undefined),
        }),
      ];
    }),

  gupy: (payload, context, sourceId, board) =>
    listOf(payload, (value) => asArray(record(value).data) ?? asArray(value)).map((item) => {
      const job = record(item);
      const id = text(job.id);
      const title = text(job.name);
      const location = placeOf(
        text(job.addressCity),
        [text(job.addressStateShortName), text(job.addressCountry)].filter(Boolean).join(', '),
      );
      return buildJsonVacancy({
        sourceId,
        context,
        externalId: id,
        title,
        company: employer('', context, board),
        location,
        isRemote: job.remoteWorking === true || text(job.workplaceType).toLowerCase() === 'remote',
        description: text(job.description) || title,
        fullDescription: text(job.fullDescription) || undefined,
        skills: asArray(job.requiredSkills)?.map((skill) => text(skill)).filter(Boolean) ?? [],
        url: text(job.jobUrl) || `https://${board}.gupy.io/jobs/${id}`,
        publishedAt: fromLooseDate(job.publishedAt),
      });
    }),

  solides: (payload, context, sourceId, board) =>
    listOf(payload, (value) => asArray(record(record(value).data).data) ?? asArray(record(value).data) ?? asArray(value))
      .filter((item) => {
        const state = text(record(item).currentState).toLowerCase();
        return !state || state === 'em_andamento';
      })
      .map((item) => {
        const job = record(item);
        const title = text(job.title);
        const location = placeOf(text(record(job.city).name), text(record(job.state).code));
        const id = text(job.id);
        return buildJsonVacancy({
          sourceId,
          context,
          externalId: id,
          title,
          company: employer('', context, board),
          location,
          isRemote: job.homeOffice === true || text(job.jobType).toLowerCase() === 'remoto',
          description: text(job.description) || title,
          skills: [],
          employmentType: text(job.jobType) || undefined,
          url: `https://${board}.vagas.solides.com.br/vaga/${id}`,
          publishedAt: fromLooseDate(job.createdAt),
        });
      }),

  icims: readHtmlJsonLdBoard,
  jobvite: readHtmlJsonLdBoard,
  oracle: readHtmlJsonLdBoard,
  successfactors: readHtmlJsonLdBoard,
  dayforce: (payload, context, sourceId, board) =>
    listOf(payload, (value) => asArray(record(value).jobPostings) ?? asArray(value)).map((item) => {
      const job = record(item);
      const locations = asArray(job.postingLocations)?.map((value) => {
        const place = record(value);
        return [text(place.cityName), text(place.stateCode), text(place.isoCountryCode)].filter(Boolean).join(', ');
      }).filter(Boolean) ?? [];
      const location = [...new Set(locations)].join('; ');
      const [tenant = '', site = ''] = board.split('/');
      const culture = text(job.cultureCode) || board.split('/')[2] || 'en-US';
      const id = text(job.jobPostingId);
      return buildJsonVacancy({
        sourceId,
        context,
        externalId: id,
        title: text(job.jobTitle),
        company: employer('', context, board),
        location: location || undefined,
        isRemote: job.hasVirtualLocation === true || /remote/i.test(location),
        description: text(job.jobDescription) || text(job.jobTitle),
        skills: [],
        url: `https://jobs.dayforcehcm.com/${encodeURIComponent(culture)}/${encodeURIComponent(tenant)}/${encodeURIComponent(site)}/jobs/${encodeURIComponent(id)}`,
        publishedAt: fromIso(job.postingStartTimestampUTC),
      });
    }),
  softgarden: (payload, context, sourceId, board) =>
    listOf(payload, (value) => asArray(record(value).dataFeedElement) ?? asArray(value)).map((item) => {
      const posting = record(record(item).item ?? item);
      const locationNodes = Array.isArray(posting.jobLocation) ? posting.jobLocation : posting.jobLocation ? [posting.jobLocation] : [];
      const locations = locationNodes.map((value) => {
        const address = record(record(value).address);
        return [text(address.addressLocality), text(address.addressRegion), text(address.addressCountry)].filter(Boolean).join(', ');
      }).filter(Boolean);
      const identifier = record(posting.identifier);
      const url = text(posting.url);
      const externalId = text(identifier.value) || url.split(/[/?#]/).filter(Boolean).pop() || '';
      const title = text(posting.title);
      const location = [...new Set(locations)].join('; ');
      return buildJsonVacancy({
        sourceId,
        context,
        externalId,
        title,
        company: employer('', context, board),
        location: location || undefined,
        isRemote: /remote/i.test(location),
        description: text(posting.description) || title,
        skills: [],
        url,
        publishedAt: fromIso(posting.datePosted),
      });
    }),
  hrmos: readHtmlJsonLdBoard,
  pandape: (payload, context, sourceId, board) =>
    listOf(payload, asArray).map((item) => {
      const job = record(item);
      const title = text(job.title);
      const location = text(job.location);
      return buildJsonVacancy({
        sourceId,
        context,
        externalId: text(job.externalId),
        title,
        company: employer('', context, board),
        location: location || undefined,
        isRemote: /remote/i.test(location),
        description: text(job.description) || title,
        skills: [],
        employmentType: text(job.employmentType) || undefined,
        url: text(job.url),
        publishedAt: fromLooseDate(job.publishedAt),
      });
    }),
  pandapelatam: (payload, context, sourceId, board) =>
    listOf(payload, asArray).map((item) => {
      const job = record(item);
      const title = text(job.title);
      const location = text(job.location);
      return buildJsonVacancy({
        sourceId,
        context,
        externalId: text(job.externalId),
        title,
        company: employer('', context, board),
        location: location || undefined,
        isRemote: /remote/i.test(location),
        description: text(job.description) || title,
        skills: [],
        employmentType: text(job.employmentType) || undefined,
        url: text(job.url),
        publishedAt: fromLooseDate(job.publishedAt),
      });
    }),
  radancy: readHtmlJsonLdBoard,
  applitrack: (payload, context, sourceId, board) =>
    listOf(payload, asArray).map((item) => {
      const job = record(item);
      const title = text(job.title);
      const location = text(job.location);
      return buildJsonVacancy({
        sourceId,
        context,
        externalId: text(job.externalId),
        title,
        company: employer('', context, board),
        location: location || undefined,
        isRemote: /remote/i.test(location),
        description: text(job.description) || title,
        skills: [],
        url: text(job.url),
        publishedAt: fromLooseDate(job.publishedAt),
      });
    }),
  workstream: (payload, context, sourceId, board) =>
    listOf(payload, asArray).map((item) => {
      const job = record(item);
      const title = text(job.title);
      const location = text(job.location);
      const employmentType = text(job.employmentType).toLowerCase();
      const employment = employmentType === 'full-time' ? 'full_time' : employmentType === 'part-time' ? 'part_time' : undefined;
      return buildJsonVacancy({
        sourceId,
        context,
        externalId: text(job.externalId),
        title,
        company: employer('', context, board),
        location: location || undefined,
        isRemote: /remote/i.test(location),
        description: text(job.description) || title,
        skills: [],
        employmentType: employment,
        url: text(job.url),
        publishedAt: fromLooseDate(job.publishedAt),
      });
    }),
  cornerstone: (payload, context, sourceId, board) =>
    listOf(payload, asArray).map((item) => {
      const job = record(item);
      const locations = asArray(job.locations) ?? [];
      const location = [...new Set(locations.map((value) => {
        const place = record(value);
        return [text(place.city), text(place.country)].filter(Boolean).join(', ');
      }).filter(Boolean))].join('; ');
      const title = text(job.displayJobTitle);
      const id = text(job.requisitionId);
      return buildJsonVacancy({
        sourceId,
        context,
        externalId: id,
        title,
        company: employer('', context, board),
        location: location || undefined,
        isRemote: /remote/i.test(location),
        description: text(job.externalDescription) || title,
        skills: [],
        url: text(job.url),
        publishedAt: fromLooseDate(job.postingEffectiveDate),
      });
    }),
  hrmdirect: (payload, context, sourceId, board) =>
    listOf(payload, (value) => asArray(record(value).results) ?? asArray(value)).map((item) => {
      const job = record(item);
      const id = text(job.id);
      const title = text(job.positionTitle);
      const locations = asArray(job.locations) ?? [];
      const location = text(job.location) || [...new Set(locations.map((value) => text(record(value).country)).filter(Boolean))].join('; ');
      const remote = locations.some((value) => record(value).isRemote === true);
      return buildJsonVacancy({
        sourceId,
        context,
        externalId: id,
        title,
        company: employer('', context, board),
        location: location || undefined,
        isRemote: remote || /remote/i.test(location),
        description: text(job.description) || title,
        skills: [],
        url: text(job.url) || `https://apply.clearcompany.com/${encodeURIComponent(board)}?jobId=${encodeURIComponent(id)}`,
        publishedAt: fromLooseDate(job.postedDate),
      });
    }),
  phenom: (payload, context, sourceId, board) =>
    listOf(payload, asArray).map((item) => {
      const job = record(item);
      const title = text(job.title);
      const location = text(job.location);
      return buildJsonVacancy({
        sourceId,
        context,
        externalId: text(job.externalId),
        title,
        company: employer('', context, board),
        location: location || undefined,
        isRemote: /remote/i.test(location),
        description: text(job.description) || title,
        skills: [],
        url: text(job.url),
        publishedAt: fromLooseDate(job.publishedAt),
      });
    }),
  taleo: (payload, context, sourceId, board) =>
    listOf(payload, asArray).map((item) => {
      const job = record(item);
      const title = text(job.title);
      const location = text(job.location);
      return buildJsonVacancy({
        sourceId,
        context,
        externalId: text(job.externalId),
        title,
        company: employer('', context, board),
        location: location || undefined,
        isRemote: /remote/i.test(location),
        description: text(job.description) || title,
        skills: [],
        url: text(job.url),
        publishedAt: fromLooseDate(job.publishedAt),
      });
    }),
  paycor: (payload, context, sourceId, board) =>
    listOf(payload, asArray).map((item) => {
      const job = record(item);
      const title = text(job.title);
      const location = text(job.location);
      return buildJsonVacancy({
        sourceId,
        context,
        externalId: text(job.externalId),
        title,
        company: employer('', context, board),
        location: location || undefined,
        isRemote: /remote/i.test(location),
        description: text(job.description) || title,
        skills: [],
        url: text(job.url),
        publishedAt: fromLooseDate(job.publishedAt),
      });
    }),
  gusto: (payload, context, sourceId, board) =>
    listOf(payload, asArray).map((item) => {
      const job = record(item);
      const title = text(job.title);
      const location = text(job.location);
      return buildJsonVacancy({
        sourceId,
        context,
        externalId: text(job.externalId),
        title,
        company: employer('', context, board),
        location: location || undefined,
        isRemote: /remote/i.test(location),
        description: text(job.description) || title,
        skills: [],
        employmentType: text(job.employmentType) || undefined,
        url: text(job.url),
        publishedAt: fromLooseDate(job.publishedAt),
      });
    }),
  taleobe: readTaleobe,
  trakstar: (payload, context, sourceId, board) => {
    const xml = typeof payload === 'string' ? payload : '';
    if (!xml.toLowerCase().includes('<rss')) throw new Error(UNREADABLE);
    return xmlTags(xml, 'item').map((item) => {
      const link = xmlTag(item, 'link');
      const id = link.split(/[/?#]/).filter(Boolean).pop() || xmlTag(item, 'guid');
      const title = xmlTag(item, 'title');
      const location = [
        xmlTag(item, 'job:locationCity'),
        xmlTag(item, 'job:locationState'),
        xmlTag(item, 'job:locationCountry'),
      ].filter(Boolean).join(', ');
      return buildJsonVacancy({
        sourceId,
        context,
        externalId: id,
        title,
        company: employer('', context, board),
        location: location || undefined,
        isRemote: /remote/i.test(location),
        description: xmlTag(item, 'description') || title,
        skills: [],
        url: link,
        publishedAt: fromLooseDate(xmlTag(item, 'pubDate')),
      });
    });
  },
  factorial: (payload, context, sourceId, board) =>
    listOf(payload, asArray).map((item) => {
      const job = record(item);
      const title = text(job.title);
      const location = text(job.location);
      return buildJsonVacancy({
        sourceId,
        context,
        externalId: text(job.externalId),
        title,
        company: employer('', context, board),
        location: location || undefined,
        isRemote: /remote/i.test(location) || /remote/i.test(title),
        description: text(job.description) || title,
        skills: [],
        url: text(job.url),
        publishedAt: fromLooseDate(job.publishedAt),
      });
    }),
  hiringthing: readHtmlJsonLdBoard,
  zohorecruit: (payload, context, sourceId, board) =>
    listOf(payload, asArray).map((item) => {
      const job = record(item);
      const title = text(job.Posting_Title);
      const location = placeOf(text(job.City), text(job.Country));
      return buildJsonVacancy({
        sourceId,
        context,
        externalId: text(job.id),
        title,
        company: employer('', context, board),
        location,
        isRemote: job.Remote_Job === true || /remote/i.test(location ?? ''),
        description: text(job.description) || title,
        skills: [],
        url: text(job.url),
        publishedAt: fromLooseDate(job.postedAt),
      });
    }),
  comeet: (payload, context, sourceId, board) =>
    listOf(payload, (value) => asArray(record(value).positions) ?? asArray(value)).map((item) => {
      const job = record(item);
      const location = record(job.location);
      const details = asArray(job.details)?.map((value) => {
        const section = record(value);
        const name = text(section.name);
        const body = text(section.value);
        return body ? `${name ? `<h3>${name}</h3>` : ''}${body}` : '';
      }).filter(Boolean).join('\\n');
      const title = text(job.name);
      const workplace = text(job.workplace_type).toLowerCase();
      return buildJsonVacancy({
        sourceId,
        context,
        externalId: text(job.uid),
        title,
        company: employer(text(job.company_name), context, board),
        location: [text(location.city), text(location.state), text(location.country)].filter(Boolean).join(', ') || text(location.name) || undefined,
        isRemote: /remote/i.test(workplace),
        description: details || title,
        skills: [],
        url: text(job.url_active_page),
        publishedAt: fromIso(job.time_updated),
      });
    }),
  paylocity: readPaylocity,
  join: readJoin,
  bullhorn: readHtmlJsonLdBoard,
  paradox: readHtmlJsonLdBoard,
  neogov: readHtmlJsonLdBoard,
  onlyfy: readHtmlJsonLdBoard,
  careerspage: readHtmlJsonLdBoard,
  hrmanager: readHtmlJsonLdBoard,
  hiringroom: readHtmlJsonLdBoard,
  harri: readHtmlJsonLdBoard,
  hirehive: readHtmlJsonLdBoard,
  livehire: readHtmlJsonLdBoard,
  jobspage: readHtmlJsonLdBoard,
  easycruit: readHtmlJsonLdBoard,
  dover: readHtmlJsonLdBoard,
  enlizt: readHtmlJsonLdBoard,
  eploy: readHtmlJsonLdBoard,
  opencats: readHtmlJsonLdBoard,
  briefhq: readHtmlJsonLdBoard,
  beesite: readHtmlJsonLdBoard,
  catchtalents: readHtmlJsonLdBoard,
  catsone: readHtmlJsonLdBoard,
  odoo: readHtmlJsonLdBoard,
  talentclue: readHtmlJsonLdBoard,
  talentstorm: readHtmlJsonLdBoard,
  vention: readHtmlJsonLdBoard,
  compleo: readHtmlJsonLdBoard,
  earcu: readEarcu,
  hroffice: readHroffice,
  higherme: readHigherme,
  velorahr: readVelorahr,
  friendwork: readFriendwork,
  hurma: readHurma,
  kenjo: readKenjo,
  polymer: readPolymer,
  recruitify: readRecruitify,
  werecruit: readWerecruit,
  senior: readSenior,
  loxo: readLoxo,
  luxoft: readHtmlJsonLdBoard,
  hcshiring: readHcsHiring,
  meincheckin: readMeincheckin,
  spark: readSpark,
  umantis: readUmantis,
  cvwarehouse: readCvwarehouse,
  potok: readPotok,
  idealtraits: readIdealtraits,
  recrutei: readRecrutei,
  epreselec: readEpreselec,
  njoyn: readNjoyn,
  trinethire: readTrinethire,
  brassring: readBrassring,
  erecruiter: readErecruiter,
  epam: readHtmlJsonLdBoard,
  wpyoast: readHtmlJsonLdBoard,
  viterbit: readHtmlJsonLdBoard,
  talenthr: readHtmlJsonLdBoard,
  talentbrew: readHtmlJsonLdBoard,
  talentlyft: readHtmlJsonLdBoard,
  emply: readHtmlJsonLdBoard,
  employmenthero: readHtmlJsonLdBoard,
  firefish: readFirefish,
  appone: readHtmlJsonLdBoard,
  pyjamahr: readHtmlJsonLdBoard,
  flatchr: readFlatchr,
  beehire: readBeehire,
  jobscore: readJobscore,
  quickin: readHtmlJsonLdBoard,
  likeit: readLikeit,
  homerun: readHomerun,
  peopleforce: readHtmlJsonLdBoard,
  paycom: readPaycom,
  teamtailor: readTeamtailor,
  gohire: readHtmlJsonLdBoard,
  coveto: readCoveto,
  gethired: readHtmlJsonLdBoard,
  bizneo: readHtmlJsonLdBoard,
  digitalrecruiters: readHtmlJsonLdBoard,
  herp: readHtmlJsonLdBoard,
  hibob: readHtmlJsonLdBoard,
  helixjobs: readHtmlJsonLdBoard,
  rexx: readHtmlJsonLdBoard,
  applicantstack: readHtmlJsonLdBoard,
  freshteam: readHtmlJsonLdBoard,
  feishujobs: readHtmlJsonLdBoard,
  talentsoft: readHtmlJsonLdBoard,
  eightfold: readHtmlJsonLdBoard,
  recruiterflow: readHtmlJsonLdBoard,
  jobappnetwork: (payload, context, sourceId, board) =>
    listOf(payload, (value) => asArray(record(record(value).hits).hits) ?? asArray(value)).map((item) => {
      const job = record(record(item)._source ?? item);
      const address = record(job.address);
      const id = text(job.jobId);
      const location = [text(address.city), text(address.stateOrProvince), text(address.country)].filter(Boolean).join(', ');
      const title = text(job.title);
      return buildJsonVacancy({
        sourceId,
        context,
        externalId: id,
        title,
        company: employer('', context, board),
        location: location || undefined,
        isRemote: /remote/i.test(location),
        description: text(job.description) || title,
        skills: [],
        url: `https://apply.jobappnetwork.com/clients/${encodeURIComponent(board)}/posting/${encodeURIComponent(id)}/`,
        publishedAt: fromLooseDate(job.createdDate),
      });
    }),
  jibe: (payload, context, sourceId, board) =>
    listOf(payload, (value) => asArray(record(value).jobs) ?? asArray(value)).map((item) => {
      const job = record(record(item).data ?? item);
      const tags = Object.entries(job).filter(([key, value]) => /^tags\d*$/.test(key) && Array.isArray(value)).flatMap(([, value]) => value as unknown[]).map(text).map((tag) => tag.toLowerCase().trim());
      const modes = new Set(tags.map((tag) => tag.includes('remote') ? 'remote' : tag.includes('hybrid') ? 'hybrid' : tag.includes('onsite') || tag.includes('on-site') ? 'onsite' : '').filter(Boolean));
      const workMode = modes.size === 1 ? [...modes][0] : '';
      const title = text(job.title);
      const id = text(job.slug) || text(job.req_id);
      const metadata = record(job.meta_data);
      const canonical = text(metadata.canonical_url);
      const safeCanonical = /^https:\/\//i.test(canonical) ? canonical : '';
      return buildJsonVacancy({
        sourceId,
        context,
        externalId: id,
        title,
        company: employer(text(job.hiring_organization), context, board),
        location: text(job.location_name) || text(job.full_location) || undefined,
        isRemote: workMode === 'remote' || /remote/i.test(text(job.location_name) || text(job.full_location)),
        description: text(job.description) || title,
        skills: [],
        employmentType: undefined,
        experienceLevel: undefined,
        url: safeCanonical || `https://${board}/jobs/${encodeURIComponent(id)}`,
        publishedAt: fromLooseDate(job.posted_date),
      });
    }),
  keka: (payload, context, sourceId, board) =>
    listOf(payload, asArray).map((item) => {
      const job = record(item);
      const id = text(job.id);
      const title = text(job.title);
      const locations = asArray(job.jobLocations) ?? [];
      const location = [...new Set(locations.map((value) => {
        const place = record(value);
        return [text(place.city), text(place.state), text(place.countryName)].filter(Boolean).join(', ');
      }).filter(Boolean))].join('; ');
      const employmentType = Number(job.jobType) === 2 ? 'full_time' : 'part_time';
      return buildJsonVacancy({
        sourceId,
        context,
        externalId: id,
        title,
        company: employer('', context, board),
        location: location || undefined,
        isRemote: /remote/i.test(location) || /remote/i.test(title),
        description: text(job.description) || title,
        skills: [],
        employmentType,
        url: `https://${board}.keka.com/careers/jobdetails/${encodeURIComponent(id)}`,
        publishedAt: fromIso(job.publishedOn),
      });
    }),
  personio: (payload, context, sourceId, board) => {
    const xml = typeof payload === 'string' ? payload : '';
    if (!xml.toLowerCase().includes('<workzag-jobs')) throw new Error(UNREADABLE);
    return [...xml.matchAll(/<position[^>]*>([\s\S]*?)<\/position>/gi)].map((match) => {
      const position = match[1] ?? '';
      const id = xmlTag(position, 'id');
      const title = xmlTag(position, 'name');
      const company = xmlTag(position, 'subcompany') || employer('', context, board);
      const offices = [xmlTag(position, 'office'), ...xmlTags(position, 'office')]
        .map((office) => office.trim())
        .filter((office, index, all) => office.length > 0 && all.indexOf(office) === index);
      const description = [
        xmlTag(position, 'department'),
        xmlTag(position, 'recruitingCategory'),
        xmlTag(position, 'seniority'),
        xmlTag(position, 'yearsOfExperience'),
      ]
        .filter(Boolean)
        .join(' · ');
      return buildJsonVacancy({
        sourceId,
        context,
        externalId: id,
        title,
        company,
        location: offices.join(', ') || undefined,
        isRemote: offices.some((office) => /remote|remotely|удалён/i.test(office)),
        description: description || title,
        skills: [],
        employmentType:
          [xmlTag(position, 'employmentType'), xmlTag(position, 'schedule')]
            .filter(Boolean)
            .join(' · ') || undefined,
        experienceLevel: xmlTag(position, 'seniority') || undefined,
        url: id ? `https://${board}.jobs.personio.de/job/${id}` : '',
        publishedAt: fromIso(xmlTag(position, 'createdAt')),
      });
    });
  },
  geekhunter: readCommonAtsProvider,
  mindsight: readCommonAtsProvider,
  speedrun: readCommonAtsProvider,
  seamlesshiring: readCommonAtsProvider,
  recruiter_co_kr: readCommonAtsProvider,
  deel: readCommonAtsProvider,
  hirebridge: readCommonAtsProvider,
  hireclick: readCommonAtsProvider,
  oorwin: readCommonAtsProvider,
  humanbit: readCommonAtsProvider,
  scalis: readCommonAtsProvider,
  hrsmart: readCommonAtsProvider,
  ismartrecruit: readCommonAtsProvider,
  northstone: readCommonAtsProvider,
  rapyd: readCommonAtsProvider,
  selfrecruit: readCommonAtsProvider,
  huntflow: readCommonAtsProvider,
  intervieweb: readCommonAtsProvider,
  inploi: readCommonAtsProvider,
  prospective: readCommonAtsProvider,
  peoplesoft: readCommonAtsProvider,
  recruitingsolutions: readCommonAtsProvider,
  talentadore: readCommonAtsProvider,
  apploi: pendingAtsReader('apploi'),
  itechart: pendingAtsReader('itechart'),
  talentglade: pendingAtsReader('talentglade'),
  vouch: pendingAtsReader('vouch'),
};
function placeOf(city: string, country: string): string | undefined {
  const parts = [city, country].map((part) => part.trim()).filter((part) => part.length > 0);
  return parts.length > 0 ? parts.join(', ') : undefined;
}

function salaryAmount(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const raw = text(value).replace(/[^0-9,.-]/g, '').replace(',', '.');
  if (!raw) return undefined;
  const amount = Number(raw);
  return Number.isFinite(amount) ? amount : undefined;
}

function salaryFromRange(value: unknown): UnifiedVacancy['salary'] {
  const range = record(value);
  const from = salaryAmount(range.min ?? range.from ?? range.minimum);
  const to = salaryAmount(range.max ?? range.to ?? range.maximum);
  const currency = text(range.currency).toUpperCase();
  if (from === undefined && to === undefined) return undefined;
  return {
    ...(from !== undefined ? { from } : {}),
    ...(to !== undefined ? { to } : {}),
    ...(currency ? { currency } : {}),
  };
}

function leverSalary(value: unknown): UnifiedVacancy['salary'] {
  const salary = salaryFromRange(value);
  if (!salary) return undefined;
  const rawPeriod = record(value).interval;
  const period = leverSalaryPeriod(rawPeriod);
  return period && typeof rawPeriod === 'string'
    ? { ...salary, period, periodEvidence: { field: 'lever.salaryRange.interval', value: rawPeriod } }
    : salary;
}

/** B803: период назван площадкой. Вилка с периодом без нашей подписи (неделя, день) не берётся. */
function recruiteeSalary(value: unknown): UnifiedVacancy['salary'] {
  const salary = salaryFromRange(value);
  if (!salary) return undefined;
  const rawPeriod = text(record(value).period).trim();
  if (!rawPeriod) return salary;
  const period = recruiteeSalaryPeriod(rawPeriod);
  return period
    ? { ...salary, period, periodEvidence: { field: 'recruitee.salary.period', value: rawPeriod } }
    : undefined;
}

function cleanXmlText(value: string): string {
  let decoded = value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
  for (let pass = 0; pass < 2; pass += 1) {
    decoded = decoded
      .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
      .replace(/&#(\d+);/g, (_, decimal: string) => String.fromCodePoint(Number(decimal)))
      .replace(/&apos;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/&gt;/g, '>')
      .replace(/&lt;/g, '<')
      .replace(/&amp;/g, '&');
  }
  return decoded.trim();
}

function xmlTag(xml: string, tag: string): string {
  const pattern = '<' + tag + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + tag + '\\s*>';
  const match = new RegExp(pattern, 'i').exec(xml);
  return match?.[1] ? cleanXmlText(match[1]) : '';
}

function xmlTags(xml: string, tag: string): string[] {
  const pattern = '<' + tag + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + tag + '\\s*>';
  return [...xml.matchAll(new RegExp(pattern, 'gi'))]
    .map((match) => cleanXmlText(match[1] ?? ''))
    .filter(Boolean);
}

function readBamboohr(
  payload: unknown,
  context: JsonAdapterContext,
  sourceId: string,
  board: string,
): UnifiedVacancy[] {
  return listOf(payload, (value) => asArray(record(value).result)).map((item) => {
    const job = record(item);
    const id = text(job.id);
    const title = text(job.jobOpeningName);
    const location = record(job.location);
    const atsLocation = record(job.atsLocation);
    const city = text(location.city) || text(atsLocation.city);
    const region = text(location.state) || text(atsLocation.state) || text(atsLocation.province);
    const country = text(atsLocation.country);
    const place = placeOf(city, [region, country].filter(Boolean).join(', '));
    const status = text(job.employmentStatusLabel);
    return buildJsonVacancy({
      sourceId,
      context,
      externalId: id,
      title,
      company: employer('', context, board),
      location: place,
      isRemote: job.isRemote === true || job.locationType === '1' || /remote/i.test(status),
      description: text(job.jobDescription) || title,
      skills: text(job.departmentLabel) ? [text(job.departmentLabel)] : [],
      employmentType: status || undefined,
      url: `https://${board}.bamboohr.com/careers/${id}`,
      publishedAt: fromLooseDate(job.datePosted ?? job.createdAt),
    });
  });
}

function readTeamtailor(
  payload: unknown,
  context: JsonAdapterContext,
  sourceId: string,
  board: string,
): UnifiedVacancy[] {
  const xml = typeof payload === 'string' ? payload : '';
  if (!xml.toLowerCase().includes('<rss')) throw new Error(UNREADABLE);
  return [...xml.matchAll(/<item[^>]*>([\s\S]*?)<\/item>/gi)].map((match) => {
    const item = match[1] ?? '';
    const id = xmlTag(item, 'guid') || xmlTag(item, 'link');
    const locations = xmlTag(item, 'tt:locations');
    const firstLocation = xmlTag(locations, 'tt:location');
    const city = xmlTag(firstLocation, 'tt:city') || xmlTag(firstLocation, 'tt:name');
    const country = xmlTag(firstLocation, 'tt:country');
    const location = placeOf(city, country);
    const remoteStatus = xmlTag(item, 'remoteStatus').toLowerCase();
    const title = xmlTag(item, 'title');
    return buildJsonVacancy({
      sourceId,
      context,
      externalId: id,
      title,
      company: employer('', context, board),
      location,
      isRemote: remoteStatus === 'remote' || /remote/i.test(location ?? ''),
      description: xmlTag(item, 'description') || title,
      skills: xmlTags(item, 'tt:department'),
      url: xmlTag(item, 'link'),
      publishedAt: fromLooseDate(xmlTag(item, 'pubDate')),
    });
  });
}
