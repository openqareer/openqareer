import React from 'react';
import {
  ArrowRight,
  CalendarCheck,
  CheckCircle,
  Coins,
  Compass,
  DownloadSimple,
  FileText,
  Infinity as InfinityIcon,
  ListMagnifyingGlass,
  LockKey,
  Microphone,
  PaperPlaneTilt,
  Robot,
} from '@phosphor-icons/react';
import { DocCrumbs, PublicDocShell, type DocPageProps } from './PublicDocShell';
import { SiteLink } from './SiteLink';
import {
  ABOUT_ARTICLES,
  ABOUT_BENEFITS,
  ABOUT_CONTROL,
  ABOUT_END,
  ABOUT_FACTS,
  ABOUT_FAQ_ITEMS,
  ABOUT_FAQ_TITLE,
  ABOUT_FOUNDER_TITLE,
  ABOUT_LABEL,
  ABOUT_LEAD,
  ABOUT_METHOD_HREF,
  ABOUT_METHOD_LABEL,
  ABOUT_TITLE,
  ABOUT_TOOLS,
  ABOUT_TRUST,
  ABOUT_WHO,
  AUTHOR_MATERIALS_LABEL,
  AUTHOR_PHOTO_ALT,
  AUTHOR_TITLE,
  LINKEDIN_LABEL,
  type AboutLink,
  type AboutPoint,
} from './aboutContent';
import { HOME_TOOLS } from './landingHomeContent';
import { TOOL_ICONS } from './homeToolIcons';
import { aboutStructuredData, authorStructuredData } from './aboutStructuredData';
import { SUPPORT_EMAIL, TELEGRAM_BOT_URL } from './publicSiteContent';
import {
  AUTHOR,
  AUTHOR_BIO,
  AUTHOR_CARD_PHOTO_PATH,
  AUTHOR_PAGE_PATH,
  AUTHOR_ROLE,
} from '../../../shared/author';
import { BLOG_POSTS, BLOG_ROOT, blogPath } from '../../../shared/blog';
import { GUIDES, GUIDES_ROOT, guidePath } from '../../../shared/guides';
import { LEGAL_DOCS, legalPath } from '../../../shared/legalRegistry';

const SIGNUP_ABOUT = '/signup?from=about';
const SIGNUP_ABOUT_FREE = '/signup?from=about-free';
const SIGNUP_ABOUT_END = '/signup?from=about-end';

type Navigate = (path: string) => void;
type IconType = React.ElementType;

/** Point titles end with a full stop in the approved copy; a card title does not. */
function cardTitle(title: string): string {
  return title.replace(/\.$/u, '');
}

const FACT_ICONS: readonly IconType[] = [InfinityIcon, PaperPlaneTilt, CalendarCheck];
const BENEFIT_ICONS: readonly IconType[] = [
  Compass,
  Coins,
  ListMagnifyingGlass,
  FileText,
  Microphone,
  Robot,
];
const CONTROL_ICONS: readonly IconType[] = [PaperPlaneTilt, CheckCircle, LockKey, DownloadSimple];

function SectionHead({ title, lead }: Readonly<{ title: string; lead?: string }>) {
  return (
    <div className="pg-sh is-one">
      <div>
        <h2>{title}</h2>
        {lead ? <p>{lead}</p> : null}
      </div>
    </div>
  );
}

/** Landing-style head: the title on the left, the lead on the right. */
function SplitHead({
  title,
  lead,
  more,
}: Readonly<{ title: string; lead?: string; more?: string }>) {
  return (
    <div className={lead ? 'pg-sh' : 'pg-sh is-one'}>
      <h2>{title}</h2>
      {lead ? (
        <div>
          <p>{lead}</p>
          {more ? <p>{more}</p> : null}
        </div>
      ) : null}
    </div>
  );
}

/** Both variants are in the markup; CSS shows one by the session mark on <html>. */
function SessionCta({
  onNavigate,
  to,
  label,
  large,
}: Readonly<{ onNavigate: Navigate; to: string; label: string; large?: boolean }>) {
  const size = large ? ' is-lg' : '';
  return (
    <>
      <SiteLink to={to} className={`pg-btn is-primary${size} ps-guest`} onNavigate={onNavigate}>
        {label}
      </SiteLink>
      <SiteLink to="/app" className={`pg-btn is-primary${size} ps-member`} onNavigate={onNavigate}>
        Открыть кабинет
      </SiteLink>
    </>
  );
}

function LinkChips({ links }: Readonly<{ links: readonly AboutLink[] }>) {
  return (
    <p className="ab-chips">
      {links.map((link) => (
        <a className="ab-chip" href={link.href} key={link.href}>
          {link.label}
          <ArrowRight size={16} className="pg-icon" aria-hidden="true" />
        </a>
      ))}
    </p>
  );
}

/** Icon tile + title + text: the landing's tool-card layout for benefits and guarantees. */
function Cards({
  items,
  icons,
  className,
}: Readonly<{ items: readonly AboutPoint[]; icons?: readonly IconType[]; className: string }>) {
  return (
    <ul className={`ab-cards ${className}`}>
      {items.map((item, index) => {
        const Icon = icons?.[index];
        return (
          <li className={Icon ? 'ab-card has-icon' : 'ab-card'} key={item.title}>
            {Icon ? (
              <span className="ib">
                <Icon size={22} aria-hidden="true" />
              </span>
            ) : null}
            <h3>{cardTitle(item.title)}</h3>
            <p>{item.text}</p>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Card with the author's photo, name, role and bio. The photo is a square the
 * CSS holds at a fixed size, so a later 800 px replacement needs no layout
 * change.
 */
function AuthorCard({
  onNavigate,
  linkToPage,
}: Readonly<{ onNavigate: (path: string) => void; linkToPage: boolean }>) {
  return (
    <article className="pg-author">
      <img
        className="pg-author-photo"
        src={AUTHOR_CARD_PHOTO_PATH}
        alt={AUTHOR_PHOTO_ALT}
        width={144}
        height={144}
        loading="lazy"
        decoding="async"
      />
      <div className="pg-author-body">
        <h3>{AUTHOR.name}</h3>
        <p className="pg-author-role">{AUTHOR_ROLE}</p>
        <p>{AUTHOR_BIO}</p>
        <p className="pg-author-links">
          <a className="pg-link" href={AUTHOR.linkedin} rel="author noopener">
            {LINKEDIN_LABEL}
          </a>
          {linkToPage ? (
            <SiteLink className="pg-link" to={AUTHOR_PAGE_PATH} onNavigate={onNavigate}>
              {AUTHOR_MATERIALS_LABEL}
              <ArrowRight size={16} className="pg-icon" aria-hidden="true" />
            </SiteLink>
          ) : null}
        </p>
      </div>
    </article>
  );
}

function Articles() {
  return (
    <div className="ab-articles">
      <p className="pg-small">{ABOUT_ARTICLES.lead}</p>
      <ul>
        {ABOUT_ARTICLES.links.map((link) => (
          <li key={link.href}>
            <a className="ab-article" href={link.href}>
              {link.label}
              <ArrowRight size={16} className="pg-icon" aria-hidden="true" />
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

interface ContactRow {
  readonly href: string;
  readonly value: string;
  readonly label?: string;
  readonly rel?: string;
}

function RowGroup({ title, rows }: Readonly<{ title: string; rows: readonly ContactRow[] }>) {
  return (
    <div>
      <h3>{title}</h3>
      <ul className="ab-rows">
        {rows.map((row) => (
          <li key={row.href}>
            <a href={row.href} rel={row.rel}>
              {row.label ? <span>{row.label}</span> : null}
              <b>{row.value}</b>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Contacts() {
  return (
    <div className="ab-contacts">
      <RowGroup
        title="Связаться"
        rows={[
          { href: `mailto:${SUPPORT_EMAIL}`, label: 'Почта поддержки', value: SUPPORT_EMAIL },
          {
            href: TELEGRAM_BOT_URL,
            label: 'Telegram-бот',
            value: '@openqareer_bot',
            rel: 'noopener',
          },
          { href: AUTHOR.linkedin, label: 'Автор', value: LINKEDIN_LABEL, rel: 'author noopener' },
        ]}
      />
      <RowGroup
        title="Помощь"
        rows={[
          { href: '/support', value: 'Поддержка' },
          { href: '/faq', value: 'Вопросы и ответы' },
        ]}
      />
      <RowGroup
        title="Документы"
        rows={LEGAL_DOCS.map((doc) => ({ href: legalPath(doc.slug), value: doc.title }))}
      />
    </div>
  );
}

function Tools() {
  const byHref = new Map(HOME_TOOLS.map((tool) => [tool.href, tool]));
  return (
    <div className="tools">
      {ABOUT_TOOLS.order.flatMap((href) => {
        const tool = byHref.get(href);
        if (!tool) return [];
        const Icon = TOOL_ICONS[tool.icon];
        return [
          <a className="tool" href={tool.href} key={tool.href}>
            <span className="ib">
              <Icon size={22} aria-hidden="true" />
            </span>
            <h3>
              {tool.title}
              <ArrowRight size={16} className="ic" aria-hidden="true" />
            </h3>
            <p>{tool.text}</p>
          </a>,
        ];
      })}
    </div>
  );
}

function FaqList() {
  return (
    <div className="faq">
      {ABOUT_FAQ_ITEMS.map((item) => (
        <details className="q" key={item.question}>
          <summary>{item.question}</summary>
          <div className="a">
            <p>
              {item.answer.map((part) =>
                typeof part === 'string' ? (
                  <React.Fragment key={part}>{part}</React.Fragment>
                ) : (
                  <a href={part.href} key={part.label}>
                    {part.label}
                  </a>
                ),
              )}
            </p>
          </div>
        </details>
      ))}
    </div>
  );
}

function Facts() {
  return (
    <ul className="ab-facts">
      {ABOUT_FACTS.map((fact, index) => {
        const Icon = FACT_ICONS[index] ?? InfinityIcon;
        return (
          <li key={fact.title}>
            <span className="ib">
              <Icon size={22} aria-hidden="true" />
            </span>
            <b>{fact.title}</b>
            <span>{fact.text}</span>
          </li>
        );
      })}
    </ul>
  );
}

function Hero({ onNavigate }: Readonly<{ onNavigate: Navigate }>) {
  return (
    <section className="pg-hero is-short ab-hero">
      <div className="ps-wrap ab-hero-grid">
        <div>
          <span className="pg-eyebrow">{ABOUT_LABEL}</span>
          <h1>О проекте openqareer</h1>
          <p className="pg-lead">{ABOUT_LEAD}</p>
          <div className="pg-actions">
            <SessionCta onNavigate={onNavigate} to={SIGNUP_ABOUT} label="Найти роль" large />
            <a className="pg-link" href={ABOUT_METHOD_HREF}>
              {ABOUT_METHOD_LABEL}
            </a>
          </div>
        </div>
        <Facts />
      </div>
    </section>
  );
}

function Section({
  title,
  lead,
  more,
  first,
  children,
}: Readonly<{
  title: string;
  lead?: string;
  more?: string;
  first?: boolean;
  children: React.ReactNode;
}>) {
  return (
    <section className={first ? 'pg-sec is-first' : 'pg-sec'}>
      <div className="ps-wrap">
        <SplitHead title={title} lead={lead} more={more} />
        {children}
      </div>
    </section>
  );
}

function ValueSections({ onNavigate }: Readonly<{ onNavigate: Navigate }>) {
  return (
    <>
      <Section title={ABOUT_WHO.title} lead={ABOUT_WHO.lead} more={ABOUT_WHO.text} first>
        <ol className="how" aria-label={ABOUT_WHO.stepsTitle.replace(/:$/u, '')}>
          {ABOUT_WHO.steps.map((step, index) => (
            <li key={step.title}>
              <span className="n">{String(index + 1).padStart(2, '0')}</span>
              <h3>{cardTitle(step.title)}</h3>
              <p>{step.text}</p>
            </li>
          ))}
        </ol>
      </Section>
      <Section title={ABOUT_BENEFITS.title} lead={ABOUT_BENEFITS.lead}>
        <Cards items={ABOUT_BENEFITS.items} icons={BENEFIT_ICONS} className="is-3" />
        <div className="pg-actions ab-after">
          <p className="pg-small">{ABOUT_BENEFITS.proof}</p>
          <SessionCta onNavigate={onNavigate} to={SIGNUP_ABOUT_FREE} label="Начать бесплатно" />
          <SiteLink to="/tariffs" className="pg-btn" onNavigate={onNavigate}>
            Тарифы
          </SiteLink>
        </div>
      </Section>
      <Section title={ABOUT_TRUST.title} lead={ABOUT_TRUST.lead}>
        <Cards items={ABOUT_TRUST.items} className="is-4 is-plain" />
        <LinkChips links={ABOUT_TRUST.links} />
      </Section>
    </>
  );
}

function TrustSections({ onNavigate }: Readonly<{ onNavigate: Navigate }>) {
  return (
    <>
      <Section title={ABOUT_FOUNDER_TITLE}>
        <div className="ab-founder">
          <AuthorCard onNavigate={onNavigate} linkToPage />
          <Articles />
        </div>
      </Section>
      <Section title={ABOUT_CONTROL.title} lead={ABOUT_CONTROL.lead}>
        <Cards items={ABOUT_CONTROL.items} icons={CONTROL_ICONS} className="is-4" />
        <p className="pg-small">{ABOUT_CONTROL.note}</p>
      </Section>
      <Section title={ABOUT_TOOLS.title} lead={ABOUT_TOOLS.lead}>
        <Tools />
      </Section>
      <Section title={ABOUT_FAQ_TITLE}>
        <FaqList />
      </Section>
      <Section title="Контакты и документы">
        <Contacts />
      </Section>
    </>
  );
}

export function AboutPage({ onNavigate, signedIn, isAdmin }: DocPageProps) {
  return (
    <PublicDocShell
      onNavigate={onNavigate}
      signedIn={signedIn}
      isAdmin={isAdmin}
      title={ABOUT_TITLE}
      structuredData={aboutStructuredData()}
    >
      <div className="ab">
        <DocCrumbs current="О проекте" onNavigate={onNavigate} />
        <Hero onNavigate={onNavigate} />
        <ValueSections onNavigate={onNavigate} />
        <TrustSections onNavigate={onNavigate} />
        <section className="pg-sec ab-end">
          <div className="ps-wrap">
            <h2>{ABOUT_END.title}</h2>
            <p>{ABOUT_END.text}</p>
            <div className="pg-actions">
              <SessionCta onNavigate={onNavigate} to={SIGNUP_ABOUT_END} label="Найти роль" large />
            </div>
          </div>
        </section>
      </div>
    </PublicDocShell>
  );
}

interface Material {
  readonly href: string;
  readonly title: string;
  readonly publishedAt: string;
}

const DATE_FORMAT = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

function byNewest(items: readonly Material[]): Material[] {
  return [...items].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
}

/** Every blog post and guide, newest first. */
export function authorMaterials(): { blog: Material[]; guides: Material[] } {
  return {
    blog: byNewest(
      BLOG_POSTS.map((post) => ({
        href: blogPath(post.slug),
        title: post.h1,
        publishedAt: post.publishedAt,
      })),
    ),
    guides: byNewest(
      GUIDES.map((guide) => ({
        href: guidePath(guide.slug),
        title: guide.h1,
        publishedAt: guide.publishedAt,
      })),
    ),
  };
}

function MaterialList({ items }: Readonly<{ items: readonly Material[] }>) {
  return (
    <ul className="pg-materials">
      {items.map((item) => (
        <li key={item.href}>
          <a className="pg-link" href={item.href}>
            {item.title}
          </a>
          <time className="pg-small" dateTime={item.publishedAt}>
            {DATE_FORMAT.format(new Date(`${item.publishedAt}T00:00:00Z`))}
          </time>
        </li>
      ))}
    </ul>
  );
}

export function AuthorPage({ onNavigate, signedIn, isAdmin }: DocPageProps) {
  const { blog, guides } = authorMaterials();
  return (
    <PublicDocShell
      onNavigate={onNavigate}
      signedIn={signedIn}
      isAdmin={isAdmin}
      title={AUTHOR_TITLE}
      structuredData={authorStructuredData()}
    >
      <DocCrumbs current={AUTHOR.name} onNavigate={onNavigate} />
      <section className="pg-hero is-short">
        <div className="ps-wrap">
          <h1>{AUTHOR.name}</h1>
          <AuthorCard onNavigate={onNavigate} linkToPage={false} />
        </div>
      </section>
      <section className="pg-sec">
        <div className="ps-wrap">
          <SectionHead title={`Блог, ${blog.length}`} />
          <MaterialList items={blog} />
          <p className="pg-small">
            <a className="pg-link" href={BLOG_ROOT}>
              Все статьи блога
            </a>
          </p>
        </div>
      </section>
      <section className="pg-sec">
        <div className="ps-wrap">
          <SectionHead title={`Материалы для кандидата, ${guides.length}`} />
          <MaterialList items={guides} />
          <p className="pg-small">
            <a className="pg-link" href={GUIDES_ROOT}>
              Все материалы для кандидата
            </a>
          </p>
        </div>
      </section>
    </PublicDocShell>
  );
}
