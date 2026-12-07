/**
 * 07.12: /sitemap.xml offers search engines a short priority list, not the whole catalog.
 * Search Console showed ~2.7k indexed pages out of ~250k offered while the home page and
 * the landing pages waited. Vacancy cards go to Google through the Indexing API
 * (`googleIndexing`), which reads the full computed set, so they are not in the sitemap.
 * City and role listings are capped to the busiest ones; permanent pages and salary
 * pages stay whole.
 */
import {
  LISTINGS_SITEMAP,
  STATIC_SITEMAP,
  file,
  listingsSitemapName,
  type SitemapFile,
  type SitemapUrl,
} from './sitemapXml';

/** The busiest place and place+role listings (the input arrives sorted by vacancy count). */
export const PRIORITY_VACANCY_LISTINGS = 150;

const VACANCY_LISTING = /^\/vacancies\/[^/]+/u;

function isStatic(name: string): boolean {
  return name === STATIC_SITEMAP;
}

function isListings(name: string): boolean {
  return name === LISTINGS_SITEMAP || /^listings-\d+\.xml$/u.test(name);
}

export function priorityPublishedFiles(
  files: readonly SitemapFile[],
  limit: number = PRIORITY_VACANCY_LISTINGS,
): SitemapFile[] {
  const statics = files.filter((item) => isStatic(item.name));
  const listings = files.filter((item) => isListings(item.name)).flatMap((item) => item.urls ?? []);
  const vacancyLists = listings.filter((url) => VACANCY_LISTING.test(url.path)).slice(0, limit);
  const others = listings.filter((url) => !VACANCY_LISTING.test(url.path));
  const merged: SitemapUrl[] = [...vacancyLists, ...others];
  return [...statics, ...(merged.length ? [file(listingsSitemapName(1), merged)] : [])];
}
