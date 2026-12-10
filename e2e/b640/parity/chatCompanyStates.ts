// Сверка: b795-chat-v2 и company (макет v2). Фикстуры берутся из e2e этого экрана.
import type { Page } from '@playwright/test';
import { mockResponses, type ChatMock } from '../responsesFixture';
import { COMPANY_KEY, mockCompanyCard } from './companyParityFixture';
import type { ParityState } from './states';

const SETTLE_MS = 1000;
const DIALOG = [
  { from: 'employer', text: 'Хотим пригласить вас на интервью.', sentAt: '2026-12-05T07:30:00Z' },
  { from: 'candidate', text: 'Добрый день! С удовольствием.', sentAt: '2026-12-05T07:40:00Z' },
  { from: 'employer', text: 'Когда вам удобно созвониться?', sentAt: '2026-12-08T13:12:00Z' },
];
const REPLY = 'Удобно в четверг с 15:00 до 18:00 по Москве.';

const view = (chat: object | null, connected = true, asked: object = {}) => ({
  connected,
  chat: chat && { messages: [], unread: false, closed: false, ...chat },
  reply: null,
  opening: null,
  ...asked,
});

async function openChat(page: Page, chat: ChatMock, fill?: string): Promise<void> {
  await mockResponses(page, { chat });
  await page.goto('/app/responses/a-interview', { waitUntil: 'domcontentloaded' });
  const block = page.locator('#otklik-a-interview .ch');
  await block.getByRole('heading', { name: 'Переписка' }).waitFor({ timeout: 20_000 });
  if (fill) await block.getByLabel('Ваш ответ').fill(fill);
  await page.waitForTimeout(SETTLE_MS);
}

async function openList(page: Page): Promise<void> {
  const mark = {
    applicationId: 'a-interview',
    fresh: true,
    newAt: '2026-12-08T13:12:00Z',
    listCount: 3,
    listArchived: false,
    syncedAt: '2026-12-08T13:20:00Z',
  };
  await mockResponses(page, { chat: { marks: [mark] } });
  await page.goto('/app/responses', { waitUntil: 'domcontentloaded' });
  await page.locator('tr[data-response-id="a-interview"]').first().waitFor({ timeout: 20_000 });
  await page.waitForTimeout(SETTLE_MS);
}

async function openCompany(page: Page): Promise<void> {
  await mockCompanyCard(page);
  await page.goto(`/app/vacancies/companies/${COMPANY_KEY}`, { waitUntil: 'domcontentloaded' });
  await page.locator('#co-name').waitFor({ state: 'visible', timeout: 20_000 });
  await page.waitForTimeout(SETTLE_MS);
}

const chatState = (name: string, chat: ChatMock, fill?: string): ParityState => ({
  id: `b795-chat-v2#${name}`,
  root: 'main',
  open: (page) => openChat(page, chat, fill),
});

export const CHAT_COMPANY_PARITY_STATES: readonly ParityState[] = [
  { id: 'b795-chat-v2#spisok', root: 'main', open: openList },
  chatState('dialog', { view: view({ messages: DIALOG }) }),
  chatState('otvet', { view: view({ messages: DIALOG }) }, REPLY),
  chatState('ne-otpravlen', {
    view: view({ messages: DIALOG }, true, { reply: { text: REPLY, state: 'failed' } }),
  }),
  chatState('neprochitano', { view: view({ unread: true }) }),
  chatState('net', { view: view(null) }),
  chatState('zakryta', { view: view({ closed: true, messages: DIALOG }) }),
  chatState('oshibka', { view: null }),
  chatState('ne-podklyuchena', { view: view(null, false) }),
  { id: 'company#kompaniya', root: 'main', open: openCompany },
];
