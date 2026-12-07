import { htmlToFeedText } from '../../connectors/feedText';

/**
 * schema.org JobPosting со страницы вакансии (B641). Перенос `jsonld.go`
 * проекта github.com/strelov1/freehire (MIT, © 2026 freehire contributors):
 * узел ищется в любой форме блока — сам объект, массив узлов, `@graph` или
 * `mainEntity` у WebPage.
 */
export interface JsonLdPosting {
  readonly title: string;
  readonly company: string;
  readonly description: string;
  readonly location: string;
  readonly datePosted: string;
  readonly employmentType?: string;
  readonly remote: boolean;
  readonly identifier: string;
}

type Node = Record<string, unknown>;

const SCRIPT_RE = /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;

const isNode = (v: unknown): v is Node => typeof v === 'object' && v !== null && !Array.isArray(v);

function isJobPosting(node: Node): boolean {
  const type = node['@type'];
  const types = Array.isArray(type) ? type : [type];
  return types.some((t) => typeof t === 'string' && t.toLowerCase() === 'jobposting');
}

function postingNodes(parsed: unknown): Node[] {
  if (Array.isArray(parsed)) return parsed.filter(isNode).filter(isJobPosting);
  if (!isNode(parsed)) return [];
  if (isJobPosting(parsed)) return [parsed];
  const graph = Array.isArray(parsed['@graph']) ? parsed['@graph'] : [];
  const fromGraph = graph.filter(isNode).filter(isJobPosting);
  if (fromGraph.length > 0) return fromGraph;
  const main = parsed.mainEntity;
  return isNode(main) && isJobPosting(main) ? [main] : [];
}

const str = (v: unknown): string =>
  typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '';
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : v == null ? [] : [v]);

function placeName(place: unknown): string {
  if (typeof place === 'string') return place;
  if (!isNode(place)) return '';
  return list(place.address)
    .map((address) => {
      if (typeof address === 'string') return address;
      if (!isNode(address)) return '';
      const country = isNode(address.addressCountry)
        ? str(address.addressCountry.name)
        : str(address.addressCountry);
      return [str(address.addressLocality), str(address.addressRegion), country]
        .filter(Boolean)
        .join(', ');
    })
    .filter(Boolean)
    .join('; ');
}

function toPosting(node: Node): JsonLdPosting {
  const org = isNode(node.hiringOrganization)
    ? str(node.hiringOrganization.name)
    : str(node.hiringOrganization);
  const ident = isNode(node.identifier) ? str(node.identifier.value) : str(node.identifier);
  const location = list(node.jobLocation).map(placeName).filter(Boolean).join('; ');
  return {
    title: htmlToFeedText(str(node.title) || str(node.name)).trim(),
    company: htmlToFeedText(org).trim(),
    description: str(node.description),
    location,
    datePosted: str(node.datePosted),
    employmentType: list(node.employmentType).map(str).filter(Boolean).join(', '),
    remote: /telecommute/i.test(str(node.jobLocationType)),
    identifier: ident,
  };
}

/** Управляющие символы (код < 32) внутри строк ломают JSON.parse у части сайтов. */
function stripControlChars(raw: string): string {
  let out = '';
  for (const ch of raw) out += ch.charCodeAt(0) < 32 ? ' ' : ch;
  return out;
}

/** Каждый JobPosting страницы, в порядке появления. */
export function readJsonLdPostings(html: string): JsonLdPosting[] {
  const out: JsonLdPosting[] = [];
  for (const match of html.matchAll(SCRIPT_RE)) {
    const body = (match[1] ?? '').trim();
    if (!body) continue;
    try {
      // Управляющие символы внутри строк ломают JSON.parse у части сайтов (freehire flexjson).
      const parsed: unknown = JSON.parse(stripControlChars(body));
      out.push(...postingNodes(parsed).map(toPosting));
    } catch {
      // Невалидный блок разметки — не вакансия; остальные блоки страницы читаются.
    }
  }
  return out;
}


/** Read one schema.org JobPosting microdata record from a server-rendered detail page. */
export function readJobPostingMicrodata(html: string): JsonLdPosting[] {
  if (!/itemtype=["'][^"']*(?:https?:\/\/)?schema\.org\/JobPosting\b/i.test(html)) return [];
  const field = (property: string): string => {
    const opening = new RegExp(`<([a-z][a-z0-9:-]*)\\b(?=[^>]*\\bitemprop\\s*=\\s*["']${property}["'])[^>]*>`, 'i').exec(html);
    if (!opening) return '';
    const tag = opening[1]?.toLowerCase() ?? '';
    const attribute = /\\b(?:content|datetime|href)\\s*=\\s*(["'])(.*?)\\1/i.exec(opening[0]);
    if (attribute?.[2]) return htmlToFeedText(attribute[2]).trim();
    if (tag === 'meta' || tag === 'link') return '';
    const start = opening.index + opening[0].length;
    const closing = new RegExp(`</${tag}\\s*>`, 'i').exec(html.slice(start));
    return closing ? htmlToFeedText(html.slice(start, start + closing.index)).trim() : '';
  };
  const title = field('title');
  if (!title) return [];
  const location = [field('addressLocality'), field('addressRegion'), field('addressCountry')].filter(Boolean).join(', ');
  return [{
    title,
    company: field('hiringOrganization'),
    description: field('description') || title,
    location,
    datePosted: field('datePosted'),
    remote: /remote|telecommute/i.test(`${title} ${location} ${field('jobLocationType')}`),
    identifier: field('identifier'),
  }];
}
