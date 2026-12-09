import { expect, test } from '@playwright/test';
import { expectGates, GATES } from './gates';
import { mockResponses, type ChatMock } from './responsesFixture';

/** B795: переписка внутри раскрытого отклика и пометка в списке. */
const DIALOG = [
  { from: 'employer', text: 'Хотим пригласить вас на интервью.', sentAt: '2026-12-05T07:30:00Z' },
  { from: 'candidate', text: 'Добрый день! С удовольствием.', sentAt: '2026-12-05T07:40:00Z' },
  { from: 'employer', text: 'Когда вам удобно созвониться?', sentAt: '2026-12-08T13:12:00Z' },
];
const view = (chat: object | null, connected = true, asked: object = {}) => ({
  connected,
  chat: chat && { messages: [], unread: false, closed: false, ...chat },
  reply: null,
  opening: null,
  ...asked,
});
const reply = (state: 'pending' | 'failed') => ({
  reply: { text: 'Удобно в четверг с 15:00 до 18:00.', state },
});

const STATES: readonly [string, ChatMock, string][] = [
  ['диалог', { view: view({ messages: DIALOG }) }, 'Когда вам удобно созвониться?'],
  ['непрочитанное', { view: view({ unread: true }) }, 'работодатель не видит'],
  ['переписки нет', { view: view(null) }, 'Сообщений пока нет.'],
  ['закрыта', { view: view({ closed: true, messages: DIALOG }) }, 'Работодатель закрыл переписку.'],
  ['не загрузилась', { view: null }, 'Переписка не загрузилась.'],
  ['не подключена', { view: view(null, false) }, 'Подключите площадку этой вакансии'],
  ['отправляется', { view: view({ messages: DIALOG }, true, reply('pending')) }, 'отправляется'],
  [
    'ответ не отправлен',
    { view: view({ messages: DIALOG }, true, reply('failed')) },
    'Ответ не отправлен. Текст сохранён.',
  ],
  [
    'сообщение не открылось',
    { view: view({ unread: true }, true, { opening: 'failed' }) },
    'Сообщение не открылось.',
  ],
];

// Раскрытый отклик стоит в середине списка, а в макете B795 кнопка переписки идёт под диалогом:
// замер «главная кнопка на первом экране» при прокрутке 0 к этой карточке неприменим.
const CARD_GATES = GATES.map((gate) => gate.name).filter((name) => name !== 'first_screen');

test.describe('B795: переписка в отклике', () => {
  for (const [name, chat, text] of STATES) {
    test(`раскрытый отклик: ${name}`, async ({ page }) => {
      await mockResponses(page, { chat });
      await page.goto('/app/responses/a-interview', { waitUntil: 'domcontentloaded' });
      const block = page.locator('#otklik-a-interview .ch');
      await expect(block.getByRole('heading', { name: 'Переписка' })).toBeVisible({
        timeout: 15_000,
      });
      await expect(block).toContainText(text);
      await expectGates(page, { only: CARD_GATES });
    });
  }

  test('ответ уходит только по нажатию «Отправить»', async ({ page }) => {
    await mockResponses(page, { chat: { view: view({ messages: DIALOG }) } });
    const sent: unknown[] = [];
    page.on('request', (request) => {
      if (request.url().endsWith('/chat/replies')) sent.push(request.postDataJSON());
    });
    await page.goto('/app/responses/a-interview', { waitUntil: 'domcontentloaded' });
    const block = page.locator('#otklik-a-interview .ch');
    const send = block.getByRole('button', { name: 'Отправить' });
    await expect(send).toBeDisabled({ timeout: 15_000 });
    await block.getByLabel('Ваш ответ').fill('Удобно в четверг.');
    expect(sent).toEqual([]);
    await send.click();
    await expect.poll(() => sent).toEqual([{ text: 'Удобно в четверг.' }]);
  });

  test('новое сообщение видно словом в строке списка', async ({ page }) => {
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
    const row = page.locator('tr[data-response-id="a-interview"]');
    await expect(row.getByText('Новое сообщение').filter({ visible: true })).toBeVisible({
      timeout: 15_000,
    });
    await expectGates(page, { only: CARD_GATES });
  });
});
