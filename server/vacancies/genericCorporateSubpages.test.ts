import { describe, expect, it } from 'vitest';
import type { VacancySourceConfig } from '../domain/unifiedVacancy';
import { checkGenericCorporateSite } from './genericCorporateSiteAdapter';

const job = {
  '@context': 'https://schema.org/',
  '@type': 'JobPosting',
  title: 'Senior Backend Engineer',
  description: 'Build and run the payments platform with a small product team.',
  identifier: { '@type': 'PropertyValue', name: 'Acme', value: 'JOB-1' },
  datePosted: '2026-12-01',
  hiringOrganization: { '@type': 'Organization', name: 'Acme' },
  jobLocation: { '@type': 'Place', address: { addressLocality: 'Berlin', addressCountry: 'DE' } },
  url: 'https://acme-subpages.example/jobs/senior-backend-engineer-1',
};
const links = Array.from({ length: 8 }, (_, i) => `<a href="/careers/team-${i}">Careers ${i}</a>`).join('');
const home = `<html><head><script type="application/ld+json">${JSON.stringify(job)}</script></head><body>${links}</body></html>`;
const source = {
  id: 'src-company-site-acme',
  name: 'Acme',
  type: 'career_site',
  targetUrl: 'https://acme-subpages.example/',
} as unknown as VacancySourceConfig;

describe('career subpages (PR #1525 review)', () => {
  it('reads at most five subpages and a failed subpage keeps jobs already found', async () => {
    const requested: string[] = [];
    const result = await checkGenericCorporateSite(source, async (url) => {
      requested.push(url);
      if (url === source.targetUrl) return home;
      if (requested.length === 2) throw new Error('subpage down');
      return '';
    });
    expect(requested.length).toBeLessThanOrEqual(6);
    expect(result.vacancies.map((vacancy) => vacancy.title)).toContain('Senior Backend Engineer');
  });
});
