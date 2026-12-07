import { atsBoardEndpoint } from './atsBoardAdapters';

/* eslint-disable max-lines -- This file is an ordered catalog of site signatures; detection precedence is intentionally explicit. */

/** Распознавание ATS, встроенной в страницу вакансий компании (вынесено из genericCorporateSiteAdapter, B628). */
export type DetectedAtsProvider =
  | 'greenhouse'
  | 'cleverstaff'
  | 'gr8people'
  | 'greythr'
  | 'pyjamahr'
  | 'lever'
  | 'ashby'
  | 'ashbygraphql'
  | 'workday'
  | 'workable'
  | 'workablemarketplace'
  | 'taleobe'
  | 'smartrecruiters'
  | 'recruitee'
  | 'bamboohr'
  | 'teamtailor'
  | 'personio'
  | 'pinpoint'
  | 'peopleforce'
  | 'homerun'
  | 'gem'
  | 'quickin'
  | 'jobscore'
  | 'beehire'
  | 'flatchr'
  | 'appone'
  | 'firefish'
  | 'employmenthero'
  | 'emply'
  | 'talentlyft'
  | 'talentbrew'
  | 'catsone'
  | 'catchtalents'
  | 'clinch'
  | 'odoo'
  | 'beesite'
  | 'opencats'
  | 'concludis'
  | 'briefhq'
  | 'eploy'
  | 'enlizt'
  | 'bullhorn'
  | 'neogov'
  | 'paradox'
  | 'onlyfy'
  | 'talentclue'
  | 'talentstorm'
  | 'talenthr'
  | 'vention'
  | 'viterbit'
  | 'compleo'
  | 'earcu'
  | 'epam'
  | 'wpyoast'
  | 'hroffice'
  | 'higherme'
  | 'velorahr'
  | 'friendwork'
  | 'hurma'
  | 'kenjo'
  | 'polymer'
  | 'recruitify'
  | 'werecruit'
  | 'senior'
  | 'erecruiter'
  | 'loxo'
  | 'trinethire'
  | 'luxoft'
  | 'hcshiring'
  | 'cvwarehouse'
  | 'potok'
  | 'meincheckin'
  | 'spark'
  | 'umantis'
  | 'idealtraits'
  | 'recrutei'
  | 'epreselec'
  | 'njoyn'
  | 'brassring'
  | 'erecruiter'
  | 'careerspage'
  | 'hrmanager'
  | 'hiringroom'
  | 'harri'
  | 'hirehive'
  | 'likeit'
  | 'livehire'
  | 'jobspage'
  | 'easycruit'
  | 'darwinbox'
  | 'dover'
  | 'coveto'
  | 'recruiterflow'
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
  | 'inploi'
  | 'prospective'
  | 'peoplesoft'
  | 'apploi'
  | 'vouch'
  | 'talentglade'
  | 'itechart'
  | 'huntflow'
  | 'intervieweb'
  | 'dou';

export interface DetectedAts {
  readonly provider: DetectedAtsProvider;
  readonly endpointUrl: string;
  readonly orgId?: string;
}

/**
 * B628: доски, у которых есть адаптер ATS-доски, а своего чтения в адаптере
 * сайтов нет. Поддомен — слаг компании; служебные поддомены не считаются.
 */
const SUBDOMAIN_BOARDS: readonly [DetectedAtsProvider, RegExp][] = [
  ['bamboohr', /https?:\/\/([a-z0-9-]+)\.bamboohr\.com/i],
  ['teamtailor', /https?:\/\/([a-z0-9-]+)\.teamtailor\.com/i],
  ['personio', /https?:\/\/([a-z0-9-]+)\.jobs\.personio\.(?:de|com)/i],
  ['pinpoint', /https?:\/\/([a-z0-9-]+)\.pinpointhq\.com/i],
  ['peopleforce', /https?:\/\/([a-z0-9-]+)\.peopleforce\.io/i],
  ['talentlyft', /https?:\/\/([a-z0-9-]+)\.talentlyft\.com/i],
  ['homerun', /https?:\/\/([a-z0-9-]+)\.homerun\.co/i],
  ['likeit', /https?:\/\/([a-z0-9-]+)\.likeit\.fi/i],
  ['enlizt', /https?:\/\/([a-z0-9-]+)\.enlizt\.me/i],
  ['easycruit', /https?:\/\/([a-z0-9-]+)\.easycruit\.com/i],
  ['hirehive', /https?:\/\/([a-z0-9-]+)\.hirehive\.com/i],
  ['jobspage', /https?:\/\/([a-z0-9-]+)\.jobspage\.co/i],
  ['careerspage', /https?:\/\/([a-z0-9-]+)\.careers-page\.com/i],
  ['talenthr', /https?:\/\/jobs\.talenthr\.io\/([a-z0-9][a-z0-9-]*)/i],
  ['viterbit', /https?:\/\/([a-z0-9-]+)\.viterbit\.site/i],
  ['greythr', /https?:\/\/([a-z0-9-]+\.greythr\.com)/i],
  ['darwinbox', /https?:\/\/([a-z0-9-]+\.darwinbox\.(?:in|com))/i],
  ['gr8people', /https?:\/\/((?:[a-z0-9-]+\.)?(?:gr8people\.com|workgr8\.com))/i],
  ['hireclick', /https?:\/\/([a-z0-9-]+)\.hireclick\.com/i],
  ['oorwin', /https?:\/\/([a-z0-9-]+)\.oorwin\.com/i],
  ['scalis', /https?:\/\/([a-z0-9-]+)\.scalis\.ai/i],
  ['huntflow', /https?:\/\/([a-z0-9-]+)\.huntflow\.io/i],
  ['selfrecruit', /https?:\/\/([a-z0-9-]+)\.selfrecruit\.ge/i],
  ['intervieweb', /https?:\/\/([a-z0-9-]+\.intervieweb\.it)/i],
];;;;;;
const SERVICE_SUBDOMAIN = /^(?:www|app|api|static|assets|cdn|res|scripts|help|support|blog)$/i;

function subdomainBoard(text: string): DetectedAts | null {
  for (const [provider, pattern] of SUBDOMAIN_BOARDS) {
    const re = new RegExp(pattern.source, 'gi');
    for (const m of text.matchAll(re)) {
      const slug = m[1];
      if (slug && !SERVICE_SUBDOMAIN.test(slug)) return { provider, endpointUrl: '', orgId: slug };
    }
  }
  return null;
}

const ATS_MATCHERS: Array<(text: string) => DetectedAts | null> = [
  (text) => {
    const m = text.match(/https?:\/\/apply-jobs\.apploi\.com\/jobs\/([a-z0-9][a-z0-9-]{0,127})(?:[/?#\s]|$)/i);
    const team = /"team_id"\s*:\s*([1-9][0-9]{0,11})\s*,\s*"teams_to_show"\s*:\s*"([0-9,]+)"/i.exec(text);
    if (!m?.[1] || !team?.[1] || !team[2]?.split(',').includes(team[1])) return null;
    const board = team[1];
    return {
      provider: 'apploi',
      endpointUrl: `https://api.apploi.com/v1/search/jobs/?language=en&source=company_profile_page&location_filter=0&teams=${encodeURIComponent(board)}`,
      orgId: board,
    };
  },
  (text) => {
    const m = text.match(/vouch\.careers\/companies\/([a-z0-9][a-z0-9-]{0,127})(?:\/|[?#\s]|$)/i);
    if (!m?.[1]) return null;
    const board = m[1].toLowerCase();
    return { provider: 'vouch', endpointUrl: `https://vouch.careers/companies/${encodeURIComponent(board)}`, orgId: board };
  },
  (text) => {
    const m = text.match(/https?:\/\/([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9]))\.talentglade\.com\/apply\/([0-9a-f]{32})(?:[/?#\s]|$)/i);
    if (!m?.[1]) return null;
    const board = m[1].toLowerCase();
    return {
      provider: 'talentglade',
      endpointUrl: `https://${encodeURIComponent(board)}.talentglade.com/__careers?company_slug=${encodeURIComponent(board)}&type=jobs`,
      orgId: board,
    };
  },
  (text) => {
    const m = text.match(/https?:\/\/(itechartgroup\.by)\/job-openings\/[a-z0-9-]+(?:[/?#\s]|$)/i);
    if (!m?.[1]) return null;
    const board = m[1].toLowerCase();
    return { provider: 'itechart', endpointUrl: `https://${board}/sitemap.xml`, orgId: board };
  },
  (text) => {
    const m = text.match(/jobs\.humanbit\.ai\/([a-z0-9][a-z0-9-]*)\/(?:jobs\/[a-z0-9-]+)?/i);
    if (!m?.[1]) return null;
    const board = m[1].toLowerCase();
    return {
      provider: 'humanbit',
      endpointUrl: 'https://jobs.humanbit.ai/' + encodeURIComponent(board),
      orgId: board,
    };
  },
  (text) => {
    const m = text.match(/jobs\.deel\.com\/([a-z0-9][a-z0-9-]*)\/(?:job-details\/[^/]+\/overview)?/i);
    if (!m?.[1]) return null;
    const board = m[1].toLowerCase();
    return {
      provider: 'deel',
      endpointUrl: 'https://jobs.deel.com/' + encodeURIComponent(board),
      orgId: board,
    };
  },
  (text) => {
    const m = text.match(/recruit\.hirebridge\.com\/v3\/CareerCenter\/v2\/details\.aspx\?[^"'\s]*?cid=([0-9]+)/i);
    if (!m?.[1]) return null;
    const board = m[1];
    return {
      provider: 'hirebridge',
      endpointUrl: 'https://hbapi.hirebridge.com/careercenter/v2/GetJobListings?cid=' + encodeURIComponent(board) + '&language=&nodesc=1',
      orgId: board,
    };
  },
  (text) => {
    const m = text.match(/www\.inploi\.com\/company\/([a-z0-9][a-z0-9-]{0,127})\/search/i);
    if (!m?.[1]) return null;
    return {
      provider: 'inploi',
      endpointUrl: 'https://api.inploi.com/search/results',
      orgId: m[1].toLowerCase(),
    };
  },
  (text) => {
    const m = text.match(/ohws\.prospective\.ch\/public\/v1\/medium\/([1-9][0-9]{0,9})\/jobs/i);
    if (!m?.[1]) return null;
    return {
      provider: 'prospective',
      endpointUrl: `https://ohws.prospective.ch/public/v1/medium/${m[1]}/jobs?lang=de&limit=200&offset=0`,
      orgId: m[1],
    };
  },
  (text) => {
    const m = text.match(/https?:\/\/([^/?#]+)\/psc\/([^/]+)\/([^/]+)\/([^/]+)\/c\/HRS_HRAM_FL\.HRS_CG_SEARCH_FL\.GBL/i);
    if (!m?.[1] || !m?.[2] || !m?.[3] || !m?.[4]) return null;
    const board = `${m[1].toLowerCase()}/${m[2]}/${m[3]}/${m[4]}`;
    return { provider: 'peoplesoft', endpointUrl: atsBoardEndpoint('peoplesoft', board), orgId: board };
  },
  (text) => {
    const m = text.match(/([a-z0-9.-]+\.hrdepartment\.com)\/hrsmart\/ats\/(?:JobSearch\/viewAll|Posting\/view\/\d+)/i);
    if (!m?.[1]) return null;
    const board = m[1].toLowerCase();
    return { provider: 'hrsmart', endpointUrl: `https://${board}/hrsmart/ats/JobSearch/viewAll`, orgId: board };
  },
  (text) => {
    const m = text.match(/app\.ismartrecruit\.com\/openJobWebsite\?[^"'\s]*?tenantId=(E7p[A-Za-z0-9+/=_-]+Q9e)/i);
    if (!m?.[1]) return null;
    try {
      const wrapped = m[1];
      let payload = wrapped.slice(3, -3).replace(/-/g, '+').replace(/_/g, '/');
      payload += '='.repeat((4 - payload.length % 4) % 4);
      const board = Buffer.from(payload, 'base64').toString('utf8');
      if (!/^[a-z0-9.-]+_[a-z0-9._-]+$/i.test(board)) return null;
      return { provider: 'ismartrecruit', endpointUrl: `https://app.ismartrecruit.com/openJobWebsite?tenantId=${encodeURIComponent(wrapped)}&view=grid&col=2&lang=en`, orgId: board };
    } catch {
      return null;
    }
  },
  (text) => {
    if (!/www\.rapyd\.net\/company\/careers(?:-search|\/positions\/)/i.test(text)) return null;
    return { provider: 'rapyd', endpointUrl: 'https://www.rapyd.net/company/careers-search/', orgId: 'www.rapyd.net' };
  },
  (text) => {
    const m = text.match(
      /https?:\/\/([a-z0-9_-]+\.wd\d+\.myworkdayjobs\.com)\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?([a-z0-9_-]+)/i,
    );
    if (!m) return null;
    const [host, site] = [m[1], m[2]];
    const tenant = host.split('.')[0];
    return {
      provider: 'workday',
      endpointUrl: `https://${host}/wday/cxs/${tenant}/${site}/jobs`,
      orgId: `${tenant}/${site}`,
    };
  },
  (text) => {
    // B628: embed ?for=slug и boards-api; служебные слова — только целиком.
    const embed = text.match(/greenhouse\.io\/embed\/job_board(?:\/js)?\?for=([a-z0-9_-]+)/i);
    const api = text.match(/boards-api\.greenhouse\.io\/v1\/boards\/([a-z0-9_-]+)/i);
    const page = text.match(
      /(?:boards\.greenhouse\.io|job-boards\.greenhouse\.io|job-boards\.eu\.greenhouse\.io)\/([a-z0-9_-]+)/i,
    );
    const slug = embed?.[1] ?? api?.[1] ?? page?.[1];
    if (!slug || /^(?:embed|api|v1)$/i.test(slug)) return null;
    return {
      provider: 'greenhouse',
      endpointUrl: `https://boards-api.greenhouse.io/v1/boards/${slug}/jobs`,
      orgId: slug,
    };
  },
  (text) => {
    const m = text.match(
      /(?:jobs\.ashbyhq\.com\/|api\.ashbyhq\.com\/posting-api\/job-board\/)([a-z0-9_.-]+)/i,
    );
    if (!m?.[1]) return null;
    return {
      provider: 'ashby',
      endpointUrl: `https://api.ashbyhq.com/posting-api/job-board/${m[1]}`,
      orgId: m[1],
    };
  },
  (text) => {
    const m = text.match(/(?:jobs\.lever\.co|jobs\.eu\.lever\.co)\/([a-z0-9_-]+)/i);
    if (!m?.[1]) return null;
    const isEu = /jobs\.eu\.lever\.co/i.test(text);
    return {
      provider: 'lever',
      endpointUrl: isEu
        ? `https://api.eu.lever.co/v0/postings/${m[1]}?mode=json`
        : `https://api.lever.co/v0/postings/${m[1]}?mode=json`,
      orgId: m[1],
    };
  },
  (text) => {
    const service = /^(?:api|j|widget|assets|www|apply|jobs|careers)$/i;
    const page = text.match(/apply\.workable\.com\/(?:[a-z]{2}\/)?([a-z0-9_-]+)/i);
    const sub = text.match(/\b([a-z0-9-]+)\.workable\.com/i);
    const slug = [page?.[1], sub?.[1]].find((s) => s && !service.test(s));
    if (!slug) return null;
    return {
      provider: 'workable',
      endpointUrl: `https://apply.workable.com/api/v1/widget/accounts/${slug}?details=true`,
      orgId: slug,
    };
  },
  (text) => {
    const m = text.match(
      /(?:(?:jobs|careers)\.smartrecruiters\.com\/|api\.smartrecruiters\.com\/v1\/companies\/)([a-z0-9_-]+)/i,
    );
    if (!m?.[1]) return null;
    return {
      provider: 'smartrecruiters',
      endpointUrl: `https://api.smartrecruiters.com/v1/companies/${m[1]}/postings`,
      orgId: m[1],
    };
  },
  (text) => {
    const m = text.match(/(?:([a-z0-9_-]+)\.recruitee\.com|recruitee\.com\/([a-z0-9_-]+))/i);
    const slug = m?.[1] || m?.[2];
    if (!slug || /^(?:api|assets|static|blog|www|careers)$/i.test(slug)) return null;
    return {
      provider: 'recruitee',
      endpointUrl: `https://${slug}.recruitee.com/api/offers/`,
      orgId: slug,
    };
  },
  (text) => {
    const m = text.match(/jobs\.dou\.ua\/companies\/([a-z0-9_-]+)\/vacancies/i);
    if (!m?.[1]) return null;
    return {
      provider: 'dou',
      endpointUrl: `https://jobs.dou.ua/companies/${m[1]}/vacancies/`,
      orgId: m[1],
    };
  },
  (text) => {
    const m = text.match(/(?:https?:\/\/)?(?:www\.)?recruiterflow\.com\/([a-z0-9-]+)(?:\/jobs)?(?:\/|[?#\s]|$)/i);
    if (!m?.[1] || /^(?:api|assets|careers|jobs|www)$/i.test(m[1])) return null;
    return {
      provider: 'recruiterflow',
      endpointUrl: `https://recruiterflow.com/${m[1]}/jobs`,
      orgId: m[1],
    };
  },
  (text) => {
    const m = text.match(/(?:https?:\/\/)?(k[0-9]{3,7})\.coveto\.de(?:\/|$)/i);
    if (!m?.[1]) return null;
    return {
      provider: 'coveto',
      endpointUrl: `https://${m[1]}.coveto.de/public/rss/`,
      orgId: m[1].toLowerCase(),
    };
  },
  (text) => {
    const m = text.match(/(?:https?:\/\/)?jobs\.gem\.com\/(?!api(?:\/|$))([a-z0-9_-]+)(?:\/|[?#\s]|$)/i);
    const slug = m?.[1];
    if (!slug || /^(?:assets|www)$/i.test(slug)) return null;
    return {
      provider: 'gem',
      endpointUrl: 'https://jobs.gem.com/api/public/graphql',
      orgId: slug,
    };
  },
  (text) => {
    const m = text.match(/(?:https?:\/\/)?jobs\.quickin\.io\/([a-z0-9][a-z0-9_-]*)(?:\/|[?#\s]|$)/i);
    if (!m?.[1]) return null;
    return {
      provider: 'quickin',
      endpointUrl: 'https://api.quickin.io/public/accounts/' + encodeURIComponent(m[1]),
      orgId: m[1],
    };
  },
  (text) => {
    const m = text.match(/careers\.jobscore\.com\/(?:careers|jobs)\/([a-z0-9][a-z0-9-]*)(?:\/|[?#\s]|$)/i);
    if (!m?.[1]) return null;
    return {
      provider: 'jobscore',
      endpointUrl: 'https://careers.jobscore.com/jobs/' + encodeURIComponent(m[1]) + '/feed.json?sort=date&limit=1000',
      orgId: m[1],
    };
  },
  (text) => {
    const m = text.match(/app\.beehire\.com\/users\/getPublicCampaigns\/([a-z0-9][a-z0-9_-]*)/i);
    if (!m?.[1]) return null;
    const slug = m[1];
    return {
      provider: 'beehire',
      endpointUrl: 'https://app.beehire.com/users/getPublicCampaigns/' + encodeURIComponent(slug),
      orgId: slug,
    };
  },
  (text) => {
    const m = text.match(/careers\.flatchr\.io\/(?:[a-z]{2}\/)?company\/([a-z0-9][a-z0-9-]*)(?:\.json|\/|[?#\s]|$)/i);
    if (!m?.[1]) return null;
    return {
      provider: 'flatchr',
      endpointUrl: 'https://careers.flatchr.io/company/' + encodeURIComponent(m[1]) + '.json',
      orgId: m[1],
    };
  },
  (text) => {
    const m = text.match(/jobs\.appone\.com\/(?!api(?:\/|$)|assets(?:\/|$))([a-z0-9][a-z0-9_-]*)(?:\/|[?#\s]|$)/i);
    if (!m?.[1]) return null;
    return {
      provider: 'appone',
      endpointUrl: 'https://jobs.appone.com/api/portal/v1/companyjobposts/' + encodeURIComponent(m[1]),
      orgId: m[1],
    };
  },
  (text) => {
    const m = text.match(/https?:\/\/([a-z0-9.-]+\.[a-z]{2,})\/rss\/adverts\/latest\.aspx/i);
    if (!m?.[1]) return null;
    const board = m[1].toLowerCase();
    return {
      provider: 'firefish',
      endpointUrl: 'https://' + board + '/rss/adverts/latest.aspx',
      orgId: board,
    };
  },
  (text) => {
    const m = text.match(/services\.employmenthero\.com\/ats\/api\/v1\/career_page\/organisations\/([a-z0-9]+(?:-[a-z0-9]+)*)/i);
    if (!m?.[1]) return null;
    return {
      provider: 'employmenthero',
      endpointUrl: 'https://services.employmenthero.com/ats/api/v1/career_page/organisations/' +
        encodeURIComponent(m[1]) + '/jobs?page_index=1&item_per_page=50',
      orgId: m[1],
    };
  },
  (text) => {
    const hosted = text.match(/([a-z0-9-]+)\.career\.emply\.com/i)?.[1];
    const custom = text.match(/https?:\/\/([a-z0-9.-]+\.[a-z]{2,})\/api\/integration\/vacancy\/get-page/i)?.[1];
    const board = hosted || custom;
    if (!board) return null;
    const host = hosted ? board + '.career.emply.com' : board;
    return {
      provider: 'emply',
      endpointUrl: 'https://' + host + '/api/integration/vacancy/get-page',
      orgId: board,
    };
  },
  (text) => {
    const m = text.match(/https?:\/\/([a-z0-9.-]+\.[a-z]{2,}(?:\/[a-z]{2}(?:-[a-z]{2})?)?)\/search-jobs(?:\/results)?/i);
    if (!m?.[1]) return null;
    const board = m[1].replace(/\/$/, '').toLowerCase();
    return {
      provider: 'talentbrew',
      endpointUrl: 'https://' + board + '/search-jobs/results?CurrentPage=1&RecordsPerPage=100&ActiveFacetID=0&TotalContentResults=&Distance=50&RadiusUnitType=0&Keywords=&Location=&ShowRadius=False&IsPagination=False&CustomFacetName=&FacetTerm=&FacetType=0&SearchResultsModuleName=Search+Results&SortCriteria=0&SortDirection=0&SearchType=5&PostalCode=&ResultsType=0&fc=&fl=&fcf=&afc=&afl=&afcf=',
      orgId: board,
    };
  },
  (text) => {
    const m = text.match(/https?:\/\/([a-z0-9.-]+\.[a-z]{2,}(?:\/[a-z]{2})?)\/jobs\/(?:detail\/)?[^/"'\s?#]+-\d+(?:[/?#\s]|$)/i);
    if (!m?.[1]) return null;
    return {
      provider: 'odoo',
      endpointUrl: 'https://' + m[1] + '/jobs',
      orgId: m[1],
    };
  },
  (text) => {
    const job = text.match(/https?:\/\/([a-z0-9.-]+\.[a-z]{2,})\/careers\/\d+\/jobs\/\d+/i);
    const vendor = text.match(/https?:\/\/([a-z0-9-]+\.catsone\.com)(?:\/|$)/i);
    const board = job?.[1] || vendor?.[1];
    if (!board) return null;
    return {
      provider: 'catsone',
      endpointUrl: 'https://' + board + '/careers',
      orgId: board,
    };
  },
  (text) => {
    const m = text.match(/https?:\/\/([a-z0-9.-]+\.[a-z]{2,})\/search\?data=/i) ??
      text.match(/https?:\/\/([a-z0-9-]+\.app\.beesite\.de)(?:\/|$)/i);
    if (!m?.[1]) return null;
    const board = m[1].toLowerCase();
    const data = encodeURIComponent(JSON.stringify({ LanguageCode: 'EN', SearchParameters: { FirstItem: 1, CountItem: 100 } }));
    return {
      provider: 'beesite',
      endpointUrl: 'https://' + board + '/search?data=' + data,
      orgId: board,
    };
  },
  (text) => {
    const m = text.match(/https?:\/\/([a-z0-9.-]+\.[a-z]{2,})\/live-jobs\.xml/i) ??
      text.match(/https?:\/\/([a-z0-9-]+\.eploy\.net)(?:\/|$)/i);
    if (!m?.[1]) return null;
    const board = m[1].toLowerCase();
    return {
      provider: 'eploy',
      endpointUrl: 'https://' + board + '/live-jobs.xml',
      orgId: board,
    };
  },
  (text) => {
    const m = text.match(/(?:app\.dover\.com\/(?:apply|jobs)|jobs\.dover\.com)\/([a-z0-9][a-z0-9-]*)/i);
    if (!m?.[1]) return null;
    return {
      provider: 'dover',
      endpointUrl: 'https://app.dover.com/api/v1/careers-page-slug/' + encodeURIComponent(m[1]),
      orgId: m[1],
    };
  },
  (text) => {
    const m = text.match(/public-rest([0-9]+)\.bullhornstaffing\.com\/rest-services\/([a-z0-9]+)/i);
    if (!m?.[1] || !m?.[2]) return null;
    const board = m[1] + ':' + m[2];
    return {
      provider: 'bullhorn',
      endpointUrl: 'https://public-rest' + m[1] + '.bullhornstaffing.com/rest-services/' +
        encodeURIComponent(m[2]) + '/search/JobOrder',
      orgId: board,
    };
  },
  (text) => {
    const m = text.match(/gateway\.harri\.com\/core\/api\/v1\/profile\/slug\/([a-z0-9][a-z0-9-]*)/i) ??
      text.match(/harri\.com\/([a-z0-9][a-z0-9-]*)\/job\/[0-9]+/i);
    if (!m?.[1]) return null;
    return {
      provider: 'harri',
      endpointUrl: 'https://gateway.harri.com/core/api/v1/profile/slug/' + encodeURIComponent(m[1]),
      orgId: m[1],
    };
  },
  (text) => {
    const m = text.match(/jobs\.talenthr\.io\/([a-z0-9][a-z0-9-]*)(?:\/|[?#\s]|$)/i);
    if (!m?.[1]) return null;
    return {
      provider: 'talenthr',
      endpointUrl: 'https://jobs.talenthr.io/' + encodeURIComponent(m[1]),
      orgId: m[1],
    };
  },
  (text) => {
    const m = text.match(/jobs\.workable\.com\/companies?\/([A-Za-z0-9]+)/i);
    if (!m?.[1]) return null;
    return {
      provider: 'workablemarketplace',
      endpointUrl: 'https://jobs.workable.com/api/v1/companies/' + encodeURIComponent(m[1]),
      orgId: m[1],
    };
  },
  (text) => {
    const m = text.match(/(?:www\.)?(governmentjobs\.com|schooljobs\.com)\/careers\/([a-z0-9][a-z0-9-]*)/i);
    if (!m?.[1] || !m?.[2]) return null;
    const board = m[1].toLowerCase() + '/' + m[2].toLowerCase();
    const query = new URLSearchParams({ agency: m[2], sort: 'PositionTitle', isDescendingSort: 'false', page: '1' });
    return {
      provider: 'neogov',
      endpointUrl: 'https://www.' + m[1].toLowerCase() + '/careers/home/index?' + query.toString(),
      orgId: board,
    };
  },
  (text) => {
    const m = text.match(/https?:\/\/([a-z0-9.-]+\.paradox\.ai)\/co\/([a-z0-9_.-]+)(?:\/Job|\/|[?#\s])/i);
    if (!m?.[1] || !m?.[2]) return null;
    const host = m[1].toLowerCase();
    const site = m[2].toLowerCase();
    const query = new URLSearchParams({ compsite_slug: site, limit: '100', page: '1' });
    return {
      provider: 'paradox',
      endpointUrl: 'https://' + host + '/api/job-list-site-ui/search-job?' + query.toString(),
      orgId: host + '/' + site,
    };
  },
  (text) => {
    const m = text.match(/api\.hr-manager\.net\/(?:jobportal|JobPortal)\.svc\/([A-Za-z0-9_-]+)(?:\/positionlist\/json)?/i);
    if (!m?.[1]) return null;
    const slug = m[1];
    return {
      provider: 'hrmanager',
      endpointUrl: 'https://api.hr-manager.net/jobportal.svc/' + encodeURIComponent(slug) + '/positionlist/json/?incads=1&take=2000',
      orgId: slug,
    };
  },
  (text) => {
    const m = text.match(/data-client-id=["']([a-f0-9]{32})["']/i);
    if (!m?.[1]) return null;
    const filter = 'eyJjZGVmIjpmYWxzZSwiY2xvc2VkSm9ic09mVGhlTGFzdE1vbnRocyI6IjEyIiwiY29udHJhY3QiOmZhbHNlLCJjb3VudHJpZXMiOm51bGwsImRlcGFydG1lbnQiOltdLCJpbmNsdWRlT25seUNsb3NlZEpvYnMiOmZhbHNlLCJpbmR1c3RyeSI6W10sImxhbmciOiJlcyIsIm9wIjoxLCJwb3NpdGlvbiI6W10sInByb3ZpbmNlcyI6W10sInNob3dBcmNoaXZlZEpvYnMiOmZhbHNlLCJzdWJzIjoiMSJ9';
    return {
      provider: 'talentclue',
      endpointUrl: 'https://api.talentclue.com/jswidget-ajax/jswidget/jobs/' + m[1] + '/' + filter,
      orgId: m[1],
    };
  },
  (text) => {
    const m = text.match(/data-client-id=["']([a-f0-9]{32})["']/i);
    if (!m?.[1]) return null;
    const filter = 'eyJjZGVmIjpmYWxzZSwiY2xvc2VkSm9ic09mVGhlTGFzdE1vbnRocyI6IjEyIiwiY29udHJhY3QiOmZhbHNlLCJjb3VudHJpZXMiOm51bGwsImRlcGFydG1lbnQiOltdLCJpbmNsdWRlT25seUNsb3NlZEpvYnMiOmZhbHNlLCJpbmR1c3RyeSI6W10sImxhbmciOiJlcyIsIm9wIjoxLCJwb3NpdGlvbiI6W10sInByb3ZpbmNlcyI6W10sInNob3dBcmNoaXZlZEpvYnMiOmZhbHNlLCJzdWJzIjoiMSJ9';
    return {
      provider: 'talentclue',
      endpointUrl: 'https://api.talentclue.com/jswidget-ajax/jswidget/jobs/' + m[1] + '/' + filter,
      orgId: m[1],
    };
  },
  (text) => {
    const m = text.match(/https?:\/\/([a-z0-9.-]+\.[a-z]{2,})\/jobs\/[^/?#\s]+-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?:[/?#\s]|$)/i);
    if (!m?.[1]) return null;
    const board = m[1].toLowerCase();
    return {
      provider: 'clinch',
      endpointUrl: 'https://' + board + '/sitemap.xml',
      orgId: board,
    };
  },
  (text) => {
    const m = text.match(/https?:\/\/(briefhq\.ai\/careers(?:\/|$))/i);
    if (!m?.[1]) return null;
    const board = m[1].replace(/\/+$/, '');
    return {
      provider: 'briefhq',
      endpointUrl: 'https://' + board,
      orgId: board,
    };
  },
  (text) => {
    const m = text.match(/https?:\/\/([a-z0-9-]+)\.concludis\.de/i);
    if (!m?.[1]) return null;
    return {
      provider: 'concludis',
      endpointUrl: 'https://' + m[1] + '.concludis.de/prj/lst/a181a603769c1f98ad927e7367c7aa51/GesamtlisteOffenePositionen.htm?page=1',
      orgId: m[1],
    };
  },
  (text) => {
    const m = text.match(/www\.livehire\.com\/careers\/([a-z0-9][a-z0-9_-]*)(?:\/|[?#\s]|$)/i);
    if (!m?.[1]) return null;
    return {
      provider: 'livehire',
      endpointUrl: 'https://www.livehire.com/careers-api/talent-job-search',
      orgId: m[1],
    };
  },
  (text) => {
    const m = text.match(/tbe\.taleo\.net\/ats\/servlet\/Rss\?[^"'\s]*?org=([A-Za-z0-9_]+)[^"'\s]*?[&]cws=([0-9]+)/i);
    if (!m?.[1] || !m?.[2]) return null;
    const board = m[1].toUpperCase() + ':' + m[2];
    const feed = 'https://tbe.taleo.net/ats/servlet/Rss?' +
      new URLSearchParams({ org: m[1].toUpperCase(), cws: m[2] }).toString();
    const endpointUrl = 'https://tbe.taleo.net/dispatcher/servlet/DispatcherServlet?' +
      new URLSearchParams({ org: m[1].toUpperCase(), act: 'redirectOrg', redirectUrl: feed }).toString();
    return { provider: 'taleobe', endpointUrl, orgId: board };
  },
  (text) => {
    const m = text.match(/https?:\/\/([a-z0-9.-]+\.[a-z]{2,}(?:\/[a-z0-9._-]+)*)\/index\.php\?[^"'\s]*m=careers[^"'\s]*p=showAll/i);
    if (!m?.[1]) return null;
    const board = m[1].replace(/\/+$/, '');
    return {
      provider: 'opencats',
      endpointUrl: 'https://' + board + '/index.php?m=careers&p=showAll',
      orgId: board,
    };
  },
  (text) => {
    const m = text.match(/(?:jobs|app)\.pyjamahr\.com\/([a-z0-9][a-z0-9-]*)(?:\/|[?#\s]|$)/i) ??
      text.match(/api\.pyjamahr\.com\/api\/career\/jobs\/[^"'\s]*company_slug=([a-z0-9][a-z0-9-]*)/i);
    if (!m?.[1]) return null;
    return {
      provider: 'pyjamahr',
      endpointUrl: 'https://api.pyjamahr.com/api/career/jobs/?company_slug=' + encodeURIComponent(m[1]) + '&page=1',
      orgId: m[1],
    };
  },
  (text) => {
    const m = text.match(/cleverstaff\.net\/hr\/public\/getAllOpenVacancy\?[^"'\s]*?alias=([a-z0-9][a-z0-9-]*)/i);
    if (!m?.[1]) return null;
    return {
      provider: 'cleverstaff',
      endpointUrl: 'https://cleverstaff.net/hr/public/getAllOpenVacancy?alias=' + encodeURIComponent(m[1]),
      orgId: m[1],
    };
  },
  (text) => {
    const m = text.match(/jobboard\.catch-talents\.de\/companies\/([0-9]+)(?:\/jobs|\/|[?#\s]|$)/i);
    if (!m?.[1]) return null;
    return {
      provider: 'catchtalents',
      endpointUrl: 'https://api.catch-talents.de/jobboard/companies/' + encodeURIComponent(m[1]) + '/jobs?offset=0&limit=25',
      orgId: m[1],
    };
  },
  (text) => {
    if (!/https?:\/\/join\.ventionteams\.com(?:\/|$)/i.test(text)) return null;
    return {
      provider: 'vention',
      endpointUrl: 'https://join.ventionteams.com/api/v2/pages/?type=join_vacancy.VacancyPage&fields=*&limit=20&offset=0',
      orgId: 'join.ventionteams.com',
    };
  },
  (text) => {
    const m = text.match(/jobs\.compleo\.app\/([a-z0-9][a-z0-9-]*)\/jobdetail\/[A-Za-z0-9]+/i);
    if (!m?.[1]) return null;
    return {
      provider: 'compleo',
      endpointUrl: 'https://jobs.compleo.app/sitemap.xml',
      orgId: m[1],
    };
  },
  (text) => {
    const m = text.match(/https?:\/\/([a-z0-9.-]+\.[a-z]{2,})\/jobs\/rss(?:[?#\s]|$)/i);
    if (!m?.[1]) return null;
    const board = m[1].toLowerCase();
    return {
      provider: 'earcu',
      endpointUrl: 'https://' + board + '/jobs/rss',
      orgId: board,
    };
  },
  (text) => {
    const m = text.match(/https?:\/\/(careers\.epam\.com)\/en\/vacancy\/[^/?#\s]+-(blt[a-z0-9]+)_en/i);
    if (!m?.[1]) return null;
    const board = m[1].toLowerCase();
    return {
      provider: 'epam',
      endpointUrl: 'https://' + board + '/sitemap.xml.gz',
      orgId: board,
    };
  },
  (text) => {
    if (!/schema\.org\/JobPosting/i.test(text)) return null;
    const m = text.match(/https?:\/\/([a-z0-9.-]+\.[a-z]{2,})\/job\/[0-9]+-[a-z0-9-]+/i);
    if (!m?.[1]) return null;
    const board = m[1].toLowerCase();
    return {
      provider: 'wpyoast',
      endpointUrl: 'https://' + board + '/sitemap.xml',
      orgId: board,
    };
  },
  (text) => {
    const m = text.match(/https?:\/\/([a-z0-9-]+)\.inhroffice\.com(?:\/|$)/i);
    if (!m?.[1]) return null;
    const board = m[1].toLowerCase();
    return {
      provider: 'hroffice',
      endpointUrl: 'https://' + board + '.inhroffice.com/api/nl/vacancies',
      orgId: board,
    };
  },
  (text) => {
    const m = text.match(/app\.higherme\.com\/careers\/([a-f0-9]{13})/i);
    if (!m?.[1]) return null;
    const board = m[1].toLowerCase();
    const query = new URLSearchParams({
      page: '1',
      limit: '100',
      includes: 'location,location.brand',
      'filters[brand.id]': board,
    });
    return {
      provider: 'higherme',
      endpointUrl: 'https://api.higherme.com/classic/jobs?' + query.toString(),
      orgId: board,
    };
  },
  (text) => {
    const m = text.match(/https?:\/\/([a-z0-9-]+)\.career\.velorahr\.com\/([^/?#\s]+)-([1-9][0-9]{0,8})(?:[/?#\s]|$)/i);
    if (!m?.[3]) return null;
    const board = m[3];
    const query = new URLSearchParams({ filter: '{}', range: '[0,999]', sort: '["id","DESC"]' });
    return {
      provider: 'velorahr',
      endpointUrl: 'https://api.velorahr.com/api/public/career-site/' + board + '/offers?' + query.toString(),
      orgId: board,
    };
  },
  (text) => {
    const m = text.match(/jobs\.friend\.work\/([a-z0-9][a-z0-9_-]{0,63})(?:\/|[?#\s]|$)/i);
    if (!m?.[1]) return null;
    const board = m[1];
    const query = new URLSearchParams({ token: board });
    return {
      provider: 'friendwork',
      endpointUrl: 'https://api.friend.work/Publication/CareerPortal?' + query.toString(),
      orgId: board,
    };
  },
  (text) => {
    const m = text.match(/https?:\/\/([a-z0-9-]+)\.hurma\.work(?:\/|$)/i);
    if (!m?.[1]) return null;
    const board = m[1].toLowerCase();
    return {
      provider: 'hurma',
      endpointUrl: 'https://' + board + '.hurma.work/api/v1/public-vacancies?page=1&per_page=100',
      orgId: board,
    };
  },
  (text) => {
    const m = text.match(/https?:\/\/(?!api\.)([a-z0-9-]+)\.kenjo\.io(?:\/|$)/i);
    if (!m?.[1]) return null;
    const board = m[1].toLowerCase();
    return {
      provider: 'kenjo',
      endpointUrl: 'https://' + board + '.kenjo.io/api/controller/career-site/public/' + board + '/positions',
      orgId: board,
    };
  },
  (text) => {
    const m = text.match(/jobs\.polymer\.co\/([a-z0-9][a-z0-9-]*)(?:\/|[?#\s]|$)/i);
    if (!m?.[1]) return null;
    const board = m[1].toLowerCase();
    return {
      provider: 'polymer',
      endpointUrl: 'https://api.polymer.co/v1/hire/organizations/' + encodeURIComponent(board) + '/jobs?page=1',
      orgId: board,
    };
  },
  (text) => {
    const m = text.match(/https?:\/\/([a-z0-9][a-z0-9-]*)\.recruitify\.ai(?:\/|$)/i);
    if (!m?.[1]) return null;
    const board = m[1].toLowerCase();
    return {
      provider: 'recruitify',
      endpointUrl: 'https://api.recruitify.ai/apply/project?page=1',
      orgId: board,
    };
  },
  (text) => {
    const m = text.match(/https?:\/\/careers\.werecruit\.io\/([a-z]{2})\/([a-z0-9][a-z0-9-]*)(?:\/|[?#\s]|$)/i);
    if (!m?.[1] || !m?.[2]) return null;
    const board = m[1].toLowerCase() + '/' + m[2].toLowerCase();
    return {
      provider: 'werecruit',
      endpointUrl: 'https://careers.werecruit.io/' + encodeURIComponent(m[1]) + '/' + encodeURIComponent(m[2]),
      orgId: board,
    };
  },
  (text) => {
    const m = text.match(/https?:\/\/([a-z0-9-]+)\.portaldetalentos\.senior\.com\.br\/vacancy\/[0-9]+/i);
    if (!m?.[1]) return null;
    const board = m[1].toLowerCase();
    return {
      provider: 'senior',
      endpointUrl: 'https://platform.senior.com.br/t/senior.com.br/bridge/1.0/anonymous/rest/hcm/careersmanagercandidate/queries/searchVacancies',
      orgId: board,
    };
  },
  (text) => {
    const m = text.match(/https?:\/\/((?:[a-z0-9-]+\.)*app\.loxo\.co)\/([a-z0-9][a-z0-9-]*)(?:\/job\/[A-Za-z0-9=_-]+|\/|[?#\s]|$)/i);
    if (!m?.[1] || !m?.[2]) return null;
    const board = m[1].toLowerCase() + '/' + m[2].toLowerCase();
    return {
      provider: 'loxo',
      endpointUrl: 'https://' + board,
      orgId: board,
    };
  },
  (text) => {
    const m = text.match(/https?:\/\/((?:[a-z0-9-]+\.)*app\.loxo\.co)\/([a-z0-9][a-z0-9-]*)(?:\/job\/[A-Za-z0-9=_-]+|\/|[?#\s]|$)/i);
    if (!m?.[1] || !m?.[2]) return null;
    const board = m[1].toLowerCase() + '/' + m[2].toLowerCase();
    return {
      provider: 'loxo',
      endpointUrl: 'https://' + board,
      orgId: board,
    };
  },
  (text) => {
    const m = text.match(/https?:\/\/([a-z0-9-]+)\.hcshiring\.com(?:\/|$)/i);
    if (!m?.[1]) return null;
    const board = m[1].toLowerCase();
    return {
      provider: 'hcshiring',
      endpointUrl: 'https://' + board + '.hcshiring.com/api/jobs?page=1',
      orgId: board,
    };
  },
  (text) => {
    const m = text.match(/https?:\/\/(?:www|vr)\.mein-check-in\.de\/([a-z0-9][a-z0-9_-]*)(?:\/position-[0-9]+|\/|[?#\s]|$)/i);
    if (!m?.[1]) return null;
    const board = m[1].toLowerCase();
    return {
      provider: 'meincheckin',
      endpointUrl: 'https://www.mein-check-in.de/' + encodeURIComponent(board),
      orgId: board,
    };
  },
  (text) => {
    const m = text.match(/https?:\/\/([a-z0-9-]+)\.spark\.work\/career(?:\/job\/[0-9]+(?:\/|$)|\/|$)/i);
    if (!m?.[1]) return null;
    const board = m[1].toLowerCase();
    return {
      provider: 'spark',
      endpointUrl: 'https://hub.spark.work/api/jobOpenings?pageNumber=1&pageSize=100',
      orgId: board,
    };
  },
  (text) => {
    const m = text.match(/Code\.ashx\?[^"' \s]*?cfg=([a-f0-9]{32})/i);
    if (!m?.[1]) return null;
    const board = m[1].toLowerCase();
    const endpointUrl = 'https://skk.erecruiter.pl/GetHtml.ashx?' +
      new URLSearchParams({ cfg: board, grid: 'rows', pn: '1' }).toString();
    return { provider: 'erecruiter', endpointUrl, orgId: board };
  },
  (text) => {
    const m = text.match(/Code\.ashx\?[^"'\s]*?cfg=([a-f0-9]{32})/i);
    if (!m?.[1]) return null;
    const board = m[1].toLowerCase();
    const endpointUrl = 'https://skk.erecruiter.pl/GetHtml.ashx?' +
      new URLSearchParams({ cfg: board, grid: 'rows', pn: '1' }).toString();
    return { provider: 'erecruiter', endpointUrl, orgId: board };
  },
  (text) => {
    const m = text.match(/https?:\/\/([a-z0-9.-]+\.[a-z]{2,})\/Vacancies\/[0-9]+\/Description\/[0-9]+/i);
    if (!m?.[1]) return null;
    const board = m[1].toLowerCase();
    return {
      provider: 'umantis',
      endpointUrl: 'https://' + board + '/Jobs/All',
      orgId: board,
    };
  },
  (text) => {
    const m = text.match(/jobpage\.cvwarehouse\.com\/\?[^"'\s]*?companyGuid=([a-f0-9-]{36})/i);
    if (!m?.[1]) return null;
    const board = m[1].toLowerCase();
    return {
      provider: 'cvwarehouse',
      endpointUrl: 'https://jobpage.cvwarehouse.com/?' + new URLSearchParams({ companyGuid: board }).toString(),
      orgId: board,
    };
  },
  (text) => {
    const m = text.match(/jobpage\.cvwarehouse\.com\/\?[^"'\s]*?companyGuid=([a-f0-9-]{36})/i);
    if (!m?.[1]) return null;
    const board = m[1].toLowerCase();
    return {
      provider: 'cvwarehouse',
      endpointUrl: 'https://jobpage.cvwarehouse.com/?' + new URLSearchParams({ companyGuid: board }).toString(),
      orgId: board,
    };
  },
  (text) => {
    const m = text.match(/app\.idealtraits\.com\/company\/([A-Za-z0-9+/=]+)\/careers(?:\/|[?#\s]|$)/i);
    if (!m?.[1]) return null;
    let board = m[1];
    try {
      const decoded = atob(board);
      if (/^[1-9][0-9]*$/.test(decoded)) board = decoded;
    } catch {
      return null;
    }
    const endpointUrl = 'https://app.idealtraits.com/company/' + btoa(board) + '/careers?page=1';
    return { provider: 'idealtraits', endpointUrl, orgId: board };
  },
  (text) => {
    const m = text.match(/https?:\/\/jobs\.recrutei\.com\.br\/([a-z0-9][a-z0-9-]*)(?:\/|[?#\s]|$)/i);
    if (!m?.[1]) return null;
    const board = m[1].toLowerCase();
    return {
      provider: 'recrutei',
      endpointUrl: 'https://api.recrutei.com.br/api/v2/vacancies/per-departments/' + encodeURIComponent(board),
      orgId: board,
    };
  },
  (text) => {
    const m = text.match(/https?:\/\/([a-z0-9-]+)\.potok\.io\/open\/jobs(?:\/[0-9]+|\/|[?#\s]|$)/i);
    if (!m?.[1]) return null;
    const board = m[1].toLowerCase();
    return {
      provider: 'potok',
      endpointUrl: 'https://' + board + '.potok.io/open/jobs/',
      orgId: board,
    };
  },
  (text) => {
    const m = text.match(/https?:\/\/([a-z0-9-]+)\.epreselec\.com(?:\/|$)/i);
    if (!m?.[1]) return null;
    const board = m[1].toLowerCase();
    return {
      provider: 'epreselec',
      endpointUrl: 'https://' + board + '.epreselec.com/Ofertas/Ofertas.aspx',
      orgId: board,
    };
  },
  (text) => {
    const m = text.match(/https?:\/\/(career\.luxoft\.com)\/jobs(?:\/|[?#\s]|$)/i);
    if (!m?.[1]) return null;
    const board = m[1].toLowerCase();
    return {
      provider: 'luxoft',
      endpointUrl: 'https://' + board + '/jobs?perPage=60',
      orgId: board,
    };
  },
  (text) => {
    const m = text.match(/https?:\/\/([a-z0-9-]+)\.njoyn\.com\/([a-z0-9_-]+)\/xweb\/xweb\.asp\?[^"'\s]*?clid=([0-9]+)/i);
    if (!m?.[1] || !m?.[2] || !m?.[3]) return null;
    const board = m[1].toLowerCase() + '/' + m[2].toLowerCase() + '/' + m[3];
    const query = new URLSearchParams({ NTKN: 'c', clid: m[3], Page: 'joblisting', lang: '1', pn: '1' });
    return {
      provider: 'njoyn',
      endpointUrl: 'https://' + m[1].toLowerCase() + '.njoyn.com/' + m[2].toLowerCase() +
        '/xweb/xweb.asp?' + query.toString(),
      orgId: board,
    };
  },
  (text) => {
    const m = text.match(/https?:\/\/([a-z0-9.-]+\.brassring\.com)\/TGnewUI\/Search\/Home\/Home\?[^"'\s]*?partnerid=([0-9]+)[^"'\s]*?siteid=([0-9]+)/i);
    if (!m?.[1] || !m?.[2] || !m?.[3]) return null;
    const host = m[1].toLowerCase();
    const board = host + '?partnerid=' + m[2] + '&siteid=' + m[3];
    const endpointUrl = 'https://' + host + '/TGnewUI/Search/Home/Home?' +
      new URLSearchParams({ partnerid: m[2], siteid: m[3] }).toString();
    return { provider: 'brassring', endpointUrl, orgId: board };
  },
  (text) => {
    const m = text.match(/https?:\/\/app\.trinethire\.com\/companies\/([0-9]+(?:-[a-z0-9-]+)?)\/jobs\/[0-9]+/i);
    if (!m?.[1]) return null;
    const board = m[1].toLowerCase();
    return {
      provider: 'trinethire',
      endpointUrl: 'https://app.trinethire.com/companies/' + encodeURIComponent(board) + '/jobs',
      orgId: board,
    };
  },
  subdomainBoard,
];

/**
 * Стратегия 4: Обнаружение встроенных ATS в адресе страницы или внутри HTML.
 */
export function detectEmbeddedAts(textToScan: string): DetectedAts | null {
  if (!textToScan || typeof textToScan !== 'string') return null;
  for (const matcher of ATS_MATCHERS) {
    const match = matcher(textToScan);
    if (match) return match;
  }
  return null;
}
