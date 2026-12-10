// Сверка: LinkedIn (макет linkedin.html v2). Данные те же, что у linkedin-desk.spec.ts; тексты отличаются, сверяется геометрия.
import type { Page } from '@playwright/test';
import { mockSignedInCabinet } from '../../fixtures/mockSignedInCabinet';
import type { ParityState } from './states';

const SETTLE_MS = 1000;
const PROFILE = '/app/profile/linkedin';
const POSTS = '/app/profile/linkedin/posts';
const FEED = '/app/profile/linkedin/feed';

const data = (value: unknown) => ({ json: { data: value } });
const pageOf = (items: readonly unknown[]) => ({
  items,
  total: items.length,
  offset: 0,
  limit: 20,
});

const draft = (index: number, status: string) => ({
  id: `d${index}`,
  kind: 'post',
  status,
  topic: `Тема ${index}`,
  text: `Текст черновика ${index}`,
  ...(status === 'published' ? { publishedAt: '2026-11-04T10:00:00.000Z' } : {}),
});

const POSTS_LIST = [
  draft(1, 'draft'),
  ...Array.from({ length: 5 }, (_, i) => draft(i + 2, 'published')),
];

const FEED_POST = {
  id: 'f1',
  author: 'Мария Орлова',
  headline: 'Директор по логистике',
  text: 'Запустили три склада за квартал.',
  postedAt: '2026-11-04T10:00:00.000Z',
};

interface MockOptions {
  readonly feed?: readonly unknown[];
  readonly queue?: readonly unknown[];
  readonly profile?: unknown;
  readonly draftLimit?: boolean;
}

async function mock(page: Page, options: MockOptions = {}): Promise<void> {
  await mockSignedInCabinet(page, { cabinetB640: true, billing: { initialPlan: 'max' } });
  const sections = [
    {
      id: 'headline',
      current: 'Операционный директор',
      offer: { key: 'headline', variants: ['Операционный директор · склады'], doneAt: null },
    },
  ];
  const profile = options.profile ?? { kind: 'ready', sections, rewriting: false };
  await page.route('**/api/v1/candidate/b640/linkedin/profile', (route) =>
    route.fulfill(data(profile)),
  );
  await page.route('**/api/v1/candidate/b640/linkedin/rhythm', (route) =>
    route.fulfill(
      data({ postsPerWeek: 1, days: ['fri'], time: '10:00', timezone: 'Europe/Moscow' }),
    ),
  );
  await page.route('**/api/v1/candidate/b640/linkedin/queue?*', (route) =>
    route.fulfill(data(pageOf(options.queue ?? []))),
  );
  await page.route('**/api/v1/candidate/b640/linkedin/feed-posts?*', (route) =>
    route.fulfill(data(pageOf(options.feed ?? []))),
  );
  await page.route('**/api/v1/candidate/drafts?*', (route) => route.fulfill(data(POSTS_LIST)));
  await page.route('**/api/v1/candidate/text-variants?*', (route) =>
    route.fulfill(data({ variants: [], remaining: 3 })),
  );
  if (options.draftLimit) {
    await page.route('**/api/v1/candidate/drafts', (route) =>
      route.request().method() === 'POST'
        ? route.fulfill({
            status: 402,
            json: { error: { code: 'quota_exhausted', message: 'Лимит', retryable: false } },
          })
        : route.fallback(),
    );
  }
}

async function openAt(page: Page, path: string, options: MockOptions = {}): Promise<void> {
  await mock(page, options);
  await page.goto(path, { waitUntil: 'domcontentloaded' });
  await page.locator('.page.li2').first().waitFor({ state: 'visible', timeout: 20_000 });
  await page.waitForTimeout(SETTLE_MS);
}

const state = (id: string, open: (page: Page) => Promise<void>): ParityState => ({
  id: `linkedin#${id}`,
  root: 'main',
  open,
});

export const LINKEDIN_PARITY_STATES: readonly ParityState[] = [
  state('profil', (p) => openAt(p, PROFILE)),
  state('primeneno', (p) => openAt(p, PROFILE)),
  state('publikacii', (p) => openAt(p, POSTS)),
  state('strategiya', (p) => openAt(p, `${POSTS}?view=strategy`)),
  state('tema', (p) => openAt(p, `${POSTS}?view=new`)),
  state('posty', (p) => openAt(p, `${POSTS}?post=d1`)),
  state('posty-limit', (p) => openAt(p, `${POSTS}?view=new`, { draftLimit: true })),
  state('lenta', (p) => openAt(p, FEED, { feed: [FEED_POST] })),
  state('net-postov', (p) => openAt(p, FEED)),
  state('ochered', (p) => openAt(p, `${FEED}?stage=queue`, { feed: [FEED_POST] })),
  state('zhurnal', (p) => openAt(p, `${FEED}?stage=sent`, { feed: [FEED_POST] })),
];
