/**
 * JSON-LD of /about (AboutPage + Organization + Person + FAQPage) and the author page
 * (ProfilePage + Person). The Person carries name, role, profile link and
 * employer only: no phone, personal email, address or birth date.
 */
import {
  ABOUT_PATH,
  AUTHOR,
  AUTHOR_BIO,
  AUTHOR_CARD_PHOTO_PATH,
  AUTHOR_PAGE_PATH,
} from '../../../shared/author';
import {
  ABOUT_DESCRIPTION,
  ABOUT_FAQ_ITEMS,
  AUTHOR_DESCRIPTION,
  type AboutFaqItem,
} from './aboutContent';
import {
  ORGANIZATION,
  PUBLIC_COPY_UPDATED_AT,
  breadcrumb,
  type Node,
} from './publicSiteStructuredData';
import { ORG_ID, SITE_ORIGIN, WEBSITE_ID } from './publicSiteContent';

export const AUTHOR_PERSON_ID = `${SITE_ORIGIN}${AUTHOR_PAGE_PATH}#person`;

function person(): Node {
  return {
    '@type': 'Person',
    '@id': AUTHOR_PERSON_ID,
    name: AUTHOR.name,
    jobTitle: 'Основатель',
    description: AUTHOR_BIO,
    image: `${SITE_ORIGIN}${AUTHOR_CARD_PHOTO_PATH}`,
    url: `${SITE_ORIGIN}${AUTHOR_PAGE_PATH}`,
    sameAs: [AUTHOR.linkedin],
    worksFor: { '@id': ORG_ID },
  };
}

/** Answer text for FAQPage: the visible answer without link markup. */
export function faqAnswerText(item: AboutFaqItem): string {
  return item.answer.map((part) => (typeof part === 'string' ? part : part.label)).join('');
}

function faqPage(): Node {
  return {
    '@type': 'FAQPage',
    '@id': `${SITE_ORIGIN}${ABOUT_PATH}#faq`,
    inLanguage: 'ru-RU',
    mainEntity: ABOUT_FAQ_ITEMS.map((item) => ({
      '@type': 'Question',
      name: item.question,
      acceptedAnswer: { '@type': 'Answer', text: faqAnswerText(item) },
    })),
  };
}

export function aboutStructuredData(): Node {
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'AboutPage',
        '@id': `${SITE_ORIGIN}${ABOUT_PATH}#webpage`,
        url: `${SITE_ORIGIN}${ABOUT_PATH}`,
        name: 'О проекте openqareer',
        description: ABOUT_DESCRIPTION,
        inLanguage: 'ru-RU',
        isPartOf: { '@id': WEBSITE_ID },
        about: { '@id': ORG_ID },
        mainEntity: { '@id': ORG_ID },
        publisher: { '@id': ORG_ID },
        dateModified: PUBLIC_COPY_UPDATED_AT,
      },
      { ...ORGANIZATION, founder: { '@id': AUTHOR_PERSON_ID } },
      person(),
      faqPage(),
      breadcrumb('О проекте', ABOUT_PATH),
    ],
  };
}

export function authorStructuredData(): Node {
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'ProfilePage',
        '@id': `${SITE_ORIGIN}${AUTHOR_PAGE_PATH}#webpage`,
        url: `${SITE_ORIGIN}${AUTHOR_PAGE_PATH}`,
        name: AUTHOR.name,
        description: AUTHOR_DESCRIPTION,
        inLanguage: 'ru-RU',
        isPartOf: { '@id': WEBSITE_ID },
        mainEntity: { '@id': AUTHOR_PERSON_ID },
        dateModified: PUBLIC_COPY_UPDATED_AT,
      },
      person(),
      breadcrumb(AUTHOR.name, AUTHOR_PAGE_PATH),
    ],
  };
}
