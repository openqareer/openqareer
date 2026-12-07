import { describe, expect, it } from 'vitest';
import { planCompanyChannels, type DirectoryCompany } from './companyDirectorySources';
import { DEFAULT_VACANCY_SOURCES } from './defaultVacancySources';

const company = (patch: Partial<DirectoryCompany>): DirectoryCompany => ({
  companyKey: 'acme',
  companyName: 'Acme',
  websiteUrl: null,
  careersUrl: null,
  linkedinOrgId: null,
  atsProvider: null,
  atsSlug: null,
  ...patch,
});
const on = { OPENQAREER_COMPANY_SECONDARY_CHANNELS: '1' };

describe('company secondary channels stay off by default (PR #1525 review)', () => {
  it('a bare website_url does not qualify a company for polling', () => {
    const row = company({ websiteUrl: 'https://acme-secondary-test.example/' });
    expect(planCompanyChannels(DEFAULT_VACANCY_SOURCES, [row], {}).channels).toHaveLength(0);
    expect(planCompanyChannels(DEFAULT_VACANCY_SOURCES, [row], on).channels).toHaveLength(1);
  });

  it('plans only the primary channel and adds no secondary sources', () => {
    const row = company({
      careersUrl: 'https://careers.acme-secondary-test.example/jobs',
      atsProvider: 'greenhouse',
      atsSlug: 'acmesecondarytest',
      linkedinOrgId: '123456',
    });
    const plan = planCompanyChannels(DEFAULT_VACANCY_SOURCES, [row], {});
    expect(plan.channels.map((channel) => channel.kind)).toEqual(['career_site']);
    expect(plan.sources).toHaveLength(DEFAULT_VACANCY_SOURCES.length + 1);
    const withSecondary = planCompanyChannels(DEFAULT_VACANCY_SOURCES, [row], on);
    expect(withSecondary.sources.length).toBeGreaterThan(plan.sources.length);
  });

  it('keeps the tier of an existing ATS source the company also points to', () => {
    const existing = DEFAULT_VACANCY_SOURCES.find((source) => /^ats-greenhouse-/.test(source.id) && source.enabled);
    expect(existing).toBeDefined();
    const slug = existing!.id.slice('ats-greenhouse-'.length);
    const row = company({
      careersUrl: 'https://careers.acme-secondary-test.example/jobs',
      atsProvider: 'greenhouse',
      atsSlug: slug,
    });
    const plan = planCompanyChannels(DEFAULT_VACANCY_SOURCES, [row], {});
    const after = plan.sources.find((source) => source.id === existing!.id);
    expect(after?.channelTier).toBe(2);
    expect(after?.companyKey).toBe(existing!.companyKey);
  });
});
