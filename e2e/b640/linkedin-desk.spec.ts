import { expect, test, type Page } from '@playwright/test';
import { mockSignedInCabinet } from '../fixtures/mockSignedInCabinet';
import { expectGates } from './gates';

/** LinkedIn на 1440 по linkedin.html (v2). Разметку 390 проверяет linkedin.spec.ts. */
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

const posts = [
  draft(1, 'draft'),
  ...Array.from({ length: 24 }, (_, i) => draft(i + 2, 'published')),
];

async function mock(page: Page, feed: readonly unknown[] = []): Promise<void> {
  await mockSignedInCabinet(page, { cabinetB640: true, billing: { initialPlan: 'max' } });
  const sections = [
    {
      id: 'headline',
      current: 'Операционный директор',
      offer: { key: 'headline', variants: ['Операционный директор · склады'], doneAt: null },
    },
  ];
  await page.route('**/api/v1/candidate/b640/linkedin/profile', (route) =>
    route.fulfill(data({ kind: 'ready', sections, rewriting: false })),
  );
  await page.route('**/api/v1/candidate/b640/linkedin/rhythm', (route) =>
    route.fulfill(
      data({ postsPerWeek: 1, days: ['fri'], time: '10:00', timezone: 'Europe/Moscow' }),
    ),
  );
  await page.route('**/api/v1/candidate/b640/linkedin/queue?*', (route) =>
    route.fulfill(data(pageOf([]))),
  );
  await page.route('**/api/v1/candidate/b640/linkedin/feed-posts?*', (route) =>
    route.fulfill(data(pageOf(feed))),
  );
  await page.route('**/api/v1/candidate/drafts?*', (route) => route.fulfill(data(posts)));
  await page.route('**/api/v1/candidate/text-variants?*', (route) =>
    route.fulfill(data({ variants: [], remaining: 3 })),
  );
}

async function open(page: Page, path: string): Promise<void> {
  await page.goto(path, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.page.li2')).toBeVisible({ timeout: 15_000 });
}

test.describe('LinkedIn на 1440', () => {
  test.skip(({ viewport }) => (viewport?.width ?? 0) < 768, 'разметка 1440');

  test('профиль: переключатель, предложение и «Отметить все выполненными»', async ({ page }) => {
    await mock(page);
    await open(page, PROFILE);
    await expect(page.locator('.b6-seg a')).toHaveText(['Профиль', 'Посты', 'Комментарии']);
    await expect(page.locator('.b6-offer')).toContainText('Операционный директор · склады');
    await expect(page.getByRole('button', { name: 'Отметить все выполненными' })).toBeVisible();
    await expectGates(page);
  });

  test('посты: список по 20, строка открывает черновик', async ({ page }) => {
    await mock(page);
    await open(page, POSTS);
    await expect(page.locator('li.b6-row')).toHaveCount(20);
    await page.getByRole('button', { name: 'Показать ещё' }).click();
    await expect(page.locator('li.b6-row')).toHaveCount(25);
    await expectGates(page);
    await page.getByRole('link', { name: 'Тема 1', exact: true }).click();
    await expect(page.locator('#po-text')).toHaveValue('Текст черновика 1');
    await expect(page.getByRole('button', { name: 'Одобрить и поставить в план' })).toBeVisible();
    await page.getByRole('button', { name: 'Переписать с ИИ · 3' }).click();
    const pop = await page.getByRole('dialog', { name: 'Что поменять' }).boundingBox();
    expect(pop?.width).toBe(360);
    await expectGates(page);
  });

  test('комментарии: пустая лента и стадии', async ({ page }) => {
    await mock(page);
    await open(page, FEED);
    await expect(page.locator('.rw-st')).toHaveCount(3);
    await expect(page.getByText('Новых постов нет')).toBeVisible();
    await expectGates(page);
  });

  test('комментарии: черновик — «Одобрить» и «Пропустить»', async ({ page }) => {
    await mock(page, [
      {
        draftId: 'f1',
        postUrl: null,
        postExcerpt: 'Пост о складе',
        comment: 'Комментарий к посту',
        state: 'draft',
        createdAt: '2026-11-18T10:00:00.000Z',
        scheduledAt: null,
      },
    ]);
    await open(page, FEED);
    await expect(page.locator('.b6-feed textarea')).toHaveValue('Комментарий к посту');
    await expect(page.getByRole('button', { name: 'Пропустить' })).toBeVisible();
    await expectGates(page);
  });
});
