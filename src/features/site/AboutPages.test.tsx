import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AboutPage, AuthorPage, authorMaterials } from './AboutPages';
import {
  ABOUT_DESCRIPTION,
  ABOUT_FAQ_ITEMS,
  ABOUT_LEAD,
  ABOUT_TITLE,
  ABOUT_TOOLS,
  AUTHOR_DESCRIPTION,
  AUTHOR_TITLE,
} from './aboutContent';
import { aboutStructuredData, authorStructuredData, faqAnswerText } from './aboutStructuredData';
import { AUTHOR_BIO } from '../../../shared/author';
import { BLOG_POSTS } from '../../../shared/blog';
import { HOME_TOOLS } from './landingHomeContent';
import { legalPath } from '../../../shared/legalRegistry';
import { GUIDES } from '../../../shared/guides';
import { PUBLIC_FOOTER_COLUMNS } from '../../../shared/publicSiteChrome';

const noop = () => {};
const about = renderToStaticMarkup(<AboutPage onNavigate={noop} />);
const author = renderToStaticMarkup(<AuthorPage onNavigate={noop} />);
const BANNED =
  /Executive|пробн|возврат|отзыв|\d\s?₽|гарантир|Россети Цифра[^.]*руковод|руководитель технологий|VK Tech \(/iu;

/** Text a reader sees: no scripts, no tags (hrefs of listed articles are not copy). */
function visibleText(html: string): string {
  return html.replace(/<script.*?<\/script>/gsu, '').replace(/<[^>]+>/gu, ' ');
}

function jsonLd(html: string): { '@graph': Array<Record<string, unknown>> } {
  const match = /<script type="application\/ld\+json">(.*?)<\/script>/su.exec(html);
  return JSON.parse((match?.[1] ?? '{}').replace(/\\u003c/gu, '<'));
}

describe('/about', () => {
  it('has the lead, the ten blocks in order and the exact bio', () => {
    expect(about).toContain('<h1>О проекте openqareer</h1>');
    expect(about).toContain(ABOUT_LEAD);
    const headings = [
      'Кто и для чего этот сервис?',
      'Что вы получите',
      'Откуда у нас цифры и можно ли им верить?',
      'Кто стоит за openqareer',
      'Что вы контролируете сами',
      'Попробуйте без регистрации',
      'Частые вопросы о сервисе',
      'Контакты и документы',
      'Начните с роли, которую хотите получить',
    ];
    const positions = headings.map((heading) => about.indexOf(`<h2>${heading}</h2>`));
    expect(positions.every((position) => position > 0)).toBe(true);
    expect([...positions].sort((x, y) => x - y)).toEqual(positions);
    expect(about).toContain(AUTHOR_BIO);
  });

  it('has no live-number placeholders and no «Обновлено» line', () => {
    const text = visibleText(about);
    expect(text).not.toMatch(/[{}]/u);
    expect(text).not.toContain('Обновлено');
    expect(text).toContain('Актуальное число вакансий, компаний и источников с датой обновления');
  });

  it('names no employer positions', () => {
    const text = visibleText(about) + visibleText(author);
    for (const title of ['руководитель технологий', 'техническая поддержка и внутренние сервисы']) {
      expect(text).not.toContain(title);
    }
    expect(AUTHOR_BIO).toContain('Kaspersky');
    expect(AUTHOR_BIO.split(/(?<=[.])\s/u)).toHaveLength(4);
  });

  it('buttons: right targets, at most two words, one accent per block, session variants', () => {
    for (const [href, label] of [
      ['/signup?from=about', 'Найти роль'],
      ['/signup?from=about-free', 'Начать бесплатно'],
      ['/signup?from=about-end', 'Найти роль'],
    ]) {
      expect(about).toMatch(
        new RegExp(
          `href="${href.replace('?', '\\?')}" class="pg-btn is-primary[^"]* ps-guest">${label}<`,
          'u',
        ),
      );
    }
    const main = about.slice(about.indexOf('<main'), about.indexOf('</main>'));
    expect(main.match(/ps-member">Открыть кабинет</gu)).toHaveLength(3);
    expect(about).toMatch(/href="\/tariffs" class="pg-btn">Тарифы</u);
    for (const match of main.matchAll(/class="pg-btn[^"]*"[^>]*>([^<]+)</gu)) {
      expect((match[1] ?? '').trim().split(/\s+/u).length).toBeLessThanOrEqual(2);
    }
    // one accent button per action row (guest + member variants of the same row)
    for (const row of about.split('class="pg-actions"').slice(1)) {
      const primary = (row.split('</div>')[0] ?? '').match(/pg-btn is-primary/gu) ?? [];
      expect(primary).toHaveLength(2);
    }
  });

  it('tool cards come from HOME_TOOLS and every tool link is present', () => {
    for (const tool of HOME_TOOLS) {
      expect(about).toContain(`href="${tool.href}"`);
      expect(about).toContain(tool.title);
      expect(about).toContain(tool.text);
    }
  });

  it('is built from the landing patterns: facts, ol.how, icon cards, tool cards, details.q', () => {
    expect(about).toMatch(/<ul class="ab-facts">(<li>.*?<\/li>){3}<\/ul>/su);
    expect(about.match(/<ol class="how"[^>]*>(.*?)<\/ol>/su)?.[1]?.match(/<li>/gu)).toHaveLength(5);
    expect(about).toContain('<span class="n">01</span>');
    expect(about).not.toContain('class="pg-points"');
    expect(about.match(/class="ab-card has-icon"/gu)).toHaveLength(10);
    expect(about.match(/class="ab-card"/gu)).toHaveLength(4);
    expect(about.match(/<a class="tool"/gu)).toHaveLength(ABOUT_TOOLS.order.length);
    expect(about.match(/<details class="q">/gu)).toHaveLength(ABOUT_FAQ_ITEMS.length);
    expect(about.match(/class="ab-chip"/gu)).toHaveLength(3);
    expect(about.match(/class="ab-article"/gu)).toHaveLength(3);
    expect(about.match(/<svg/gu)?.length).toBeGreaterThan(20);
    expect(about).not.toMatch(/<h3>[^<]*\.<\/h3>/u);
  });

  it('FAQ: six questions, privacy link through legalPath, and JSON-LD equals the page', () => {
    expect(ABOUT_FAQ_ITEMS).toHaveLength(6);
    expect(about).toContain(`href="${legalPath('privacy')}"`);
    const faq = jsonLd(about)['@graph'].find((node) => node['@type'] === 'FAQPage') as {
      mainEntity: Array<{ name: string; acceptedAnswer: { text: string } }>;
    };
    expect(faq.mainEntity).toHaveLength(6);
    const squash = (text: string) => text.replace(/\s+/gu, '');
    const page = squash(visibleText(about));
    faq.mainEntity.forEach((entity, index) => {
      const item = ABOUT_FAQ_ITEMS[index]!;
      expect(entity.name).toBe(item.question);
      expect(entity.acceptedAnswer.text).toBe(faqAnswerText(item));
      expect(entity.acceptedAnswer.text).not.toMatch(/\]\(|\[|<a /u);
      expect(page).toContain(squash(entity.name));
      expect(page).toContain(squash(entity.acceptedAnswer.text));
    });
    const text = JSON.stringify(jsonLd(about));
    for (const forbidden of ['Review', 'AggregateRating', 'Offer', 'JobPosting']) {
      expect(text).not.toContain(`"${forbidden}"`);
    }
  });

  it('the author photo has alt, size and lazy loading; links point to LinkedIn and the author page', () => {
    expect(about).toMatch(/<img[^>]*alt="Алексей Денисов, основатель openqareer"/u);
    expect(about).toMatch(/<img[^>]*width="144"[^>]*height="144"/u);
    expect(about).toContain('loading="lazy"');
    expect(about).toContain('href="https://www.linkedin.com/in/alexeydenisov/"');
    expect(about).toContain('href="/authors/alexey-denisov"');
    expect(about).toContain('href="/reports#method"');
    expect(about).toContain('mailto:support@openqareer.com');
    expect(about).toContain('https://t.me/openqareer_bot');
    expect(about).toContain('href="/legal/terms"');
    expect(about).toContain('href="/support"');
  });

  it('carries no inline styles and none of the banned words', () => {
    for (const html of [about, author]) {
      expect(html).not.toMatch(/ style="/u);
      expect(visibleText(html)).not.toMatch(BANNED);
    }
  });

  it('title is at most 60 characters and the description 120 to 160', () => {
    expect(ABOUT_TITLE.length).toBeLessThanOrEqual(60);
    expect(AUTHOR_TITLE.length).toBeLessThanOrEqual(60);
    for (const text of [ABOUT_DESCRIPTION, AUTHOR_DESCRIPTION]) {
      expect(text.length).toBeGreaterThanOrEqual(120);
      expect(text.length).toBeLessThanOrEqual(160);
    }
  });

  it('JSON-LD has AboutPage, Organization and a Person without private data', () => {
    const graph = jsonLd(about)['@graph'];
    const types = graph.map((node) => node['@type']);
    expect(types).toEqual(
      expect.arrayContaining(['AboutPage', 'Organization', 'Person', 'FAQPage', 'BreadcrumbList']),
    );
    const person = graph.find((node) => node['@type'] === 'Person')!;
    expect(person).toMatchObject({
      name: 'Алексей Денисов',
      jobTitle: 'Основатель',
      sameAs: ['https://www.linkedin.com/in/alexeydenisov/'],
      worksFor: { '@id': 'https://openqareer.com/#org' },
    });
    for (const key of ['telephone', 'email', 'address', 'birthDate']) {
      expect(person).not.toHaveProperty(key);
    }
    const org = graph.find((node) => node['@type'] === 'Organization')!;
    expect(org.sameAs).toEqual(expect.arrayContaining(['https://t.me/openqareer_bot']));
    expect(aboutStructuredData()['@graph']).toBeDefined();
  });

  it('the footer lists «О проекте» in the help column and not the author page', () => {
    const help = PUBLIC_FOOTER_COLUMNS.find((column) => column.title === 'Помощь')!;
    expect(help.links).toContainEqual({ label: 'О проекте', href: '/about' });
    const all = PUBLIC_FOOTER_COLUMNS.flatMap((column) => column.links.map((link) => link.href));
    expect(all).not.toContain('/authors/alexey-denisov');
  });
});

describe('/authors/alexey-denisov', () => {
  it('shows the card and lists every blog post and guide with a date and a link', () => {
    expect(author).toContain(AUTHOR_BIO);
    const { blog, guides } = authorMaterials();
    expect(blog).toHaveLength(BLOG_POSTS.length);
    expect(guides).toHaveLength(GUIDES.length);
    for (const item of [...blog, ...guides]) {
      expect(author).toContain(`href="${item.href}"`);
    }
    expect(author).toMatch(/<time[^>]*dateTime="\d{4}-\d{2}-\d{2}"/u);
    const dates = blog.map((item) => item.publishedAt);
    expect([...dates].sort().reverse()).toEqual(dates);
  });

  it('JSON-LD is a ProfilePage with the same Person', () => {
    const graph = jsonLd(author)['@graph'];
    expect(graph.map((node) => node['@type'])).toEqual(
      expect.arrayContaining(['ProfilePage', 'Person']),
    );
    expect(authorStructuredData()['@graph']).toBeDefined();
    const page = graph.find((node) => node['@type'] === 'ProfilePage')!;
    expect(page.mainEntity).toEqual({
      '@id': 'https://openqareer.com/authors/alexey-denisov#person',
    });
    expect(author).not.toContain('noindex');
  });
});
