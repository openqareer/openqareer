import { expect, test, type Page } from '@playwright/test';
import type { VacancyFitView } from '../../shared/vacancyFit';
import { mockSignedInCabinet } from '../fixtures/mockSignedInCabinet';
import { expectGates } from './gates';
import { LADOGA_ID, mockLadoga, type LadogaOptions } from './vacancyCardFixture';

const requirement = (id: string, text: string) => ({
  id,
  text,
  sourceQuote: text,
  origin: 'explicit',
  importance: 'high',
  kind: 'experience',
  hard: false,
  stopFactor: false,
  skill: true,
});

const FIT_VIEW = {
  state: 'ready',
  requirements: [
    requirement('a', 'Kubernetes'),
    requirement('b', 'Найм руководителей'),
    requirement('c', 'English C1'),
    requirement('d', 'Go и PostgreSQL'),
  ],
  result: {
    candidateId: 'c',
    vacancyId: 'cluster-0',
    algorithmVersion: 'evidence-coverage-9',
    status: 'assessed',
    calculatedAt: '2026-11-11T09:00:00Z',
    dataState: 'confirmed',
    coveragePercent: 75,
    requiredCoverage: { matched: 2, total: 4, percent: 50 },
    coverage: { matched: 2, total: 4, unknown: 1, partial: 1 },
    reason: 'assessed',
    gates: {},
    assessments: [
      {
        requirementId: 'a',
        status: 'matched',
        evidence: [
          { factId: 'f1', quote: 'Led migration of 40 services to Kubernetes across 3 regions' },
        ],
      },
      {
        requirementId: 'b',
        status: 'partial',
        evidence: [{ factId: 'f2', quote: 'Hired engineers' }],
      },
      { requirementId: 'c', status: 'unknown', evidence: [] },
      {
        requirementId: 'd',
        status: 'matched',
        evidence: [{ factId: 'f3', quote: 'Go' }],
      },
    ],
  },
  // B800 29.11: сервер отдаёт «Место · коротко» по-русски; английские цитаты выше на карточку не идут.
  cited: {
    a: 'Финтех Лаб · ИТ-директор',
    b: 'Россети Цифра · Вице-президент по технологиям',
    d: 'МИСИС · бакалавр инженерии',
  },
} as unknown as VacancyFitView;

const DETAIL = {
  id: 'cluster-0',
  description:
    'О вакансии:\nКоманда платежей, 40 человек.\n\nЗадачи:\nРуководить развитием платёжной платформы.',
  truncated: false,
  skills: [],
  responsibilities: [],
  brief: {
    duties: [
      'Руководить развитием платёжной платформы и антифрода',
      'Нанимать и растить руководителей групп',
    ],
    requirements: ['Go и PostgreSQL', 'Kubernetes', 'Найм руководителей', 'English C1'],
    conditions: ['Гибрид, 2 дня в офисе в Москве', 'ДМС, оплата обучения'],
    opening: 'Команда платежей, 40 человек.',
  },
};

/** Текст закрыт работодателем: разделов нет, «Требования: N из M» стоит под процентом (v04). */
async function openLadoga(page: Page, options: LadogaOptions = {}): Promise<void> {
  await mockSignedInCabinet(page, { cabinetB640: true, firstVacancyFitView: FIT_VIEW });
  await page.route('**/api/v1/candidate/b640/application-quota', (route) =>
    route.fulfill({
      json: { data: { plan: 'free', limit: 10, used: 7, remaining: 3, renewsAt: null }, meta: {} },
    }),
  );
  await page.route('**/api/v1/candidate/vacancies/*/detail', (route) =>
    route.fulfill({ json: { data: DETAIL } }),
  );
  await mockLadoga(page, options);
  await page.goto(`/app/vacancies/${LADOGA_ID}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('[data-b640-node="v04"]')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.vc2-head h2')).toHaveText('Руководитель разработки');
}

test.describe('B645: карточка вакансии — способы отклика, компания, знакомые', () => {
  test('«Написать Роману» открывает шаг «Отклик» с черновиком (a02d)', async ({ page }) => {
    await openLadoga(page);
    await page.route('**/api/v1/candidate/b640/contact-messages/m1', (route) =>
      route.fulfill({ status: 204 }),
    );
    await page.getByRole('button', { name: 'Написать Роману' }).click();
    await expect(page.locator('section.lead .lead-title')).toContainText('Написать Роману Ефимову');
    await expect(page.locator('.lk-inline .lk-lbl')).toHaveText('Черновик');
    await expect(page.locator('.lk-inline textarea')).toHaveValue(/Мы работали вместе/u);
    await expect(page.locator('.r6-steps [aria-current="page"]')).toHaveText('Отклик');
    await page.getByRole('button', { name: 'Не отправлять' }).click();
    await expect(page.locator('.vc2-ways li')).toHaveCount(3);
  });

  test('B682: «Другой вариант» сообщения — «Что поменять», листание, поле 44 (a02d)', async ({
    page,
  }, testInfo) => {
    await openLadoga(page);
    const variant = {
      id: 'v1',
      position: 1,
      text: 'Роман, привет!',
      wish: { chips: ['shorter'], text: '' },
      createdAt: '2026-11-24T10:00:00.000Z',
      payload: null,
    };
    let body: unknown = null;
    await page.route('**/api/v1/candidate/b640/contact-messages/m1/variants', (route) => {
      body = route.request().postDataJSON();
      return route.fulfill({
        status: 201,
        json: { data: { variant, variants: [variant], remaining: 2 } },
      });
    });
    await page.getByRole('button', { name: 'Написать Роману' }).click();
    const button = page.getByRole('button', { name: 'Переписать с ИИ · 3' });
    await button.click();
    const pop = page.getByRole('dialog', { name: 'Что поменять' });
    const wish = await pop.locator('.alt-wish').boundingBox();
    expect(wish!.height).toBe(44);
    const box = await pop.boundingBox();
    if (testInfo.project.name.includes('390')) {
      expect(box!.x).toBe(0);
      expect(box!.width).toBe(page.viewportSize()!.width);
    }
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    await page.screenshot({ path: testInfo.outputPath('message-wish.png') });
    await pop.getByRole('button', { name: 'Короче' }).click();
    await pop.getByRole('button', { name: 'Переписать с ИИ', exact: true }).click();
    const field = page.locator('.lk-inline textarea.lk-draft');
    await expect(field).toHaveValue('Роман, привет!');
    expect(body).toMatchObject({ wish: { chips: ['shorter'], text: '' } });
    const sw = page.getByRole('group', { name: 'Варианты сообщения' });
    await expect(sw).toContainText('2 из 2');
    await page.screenshot({ path: testInfo.outputPath('message-variant.png') });
    await sw.getByRole('button', { name: 'Предыдущий вариант' }).click();
    await expect(field).toHaveValue(/Мы работали вместе/u);
    // Ушли и открыли снова: тот же черновик, вариант и остаток на месте.
    await page.route('**/api/v1/candidate/text-variants?kind=message&subjectId=m1', (route) =>
      route.fulfill({ json: { data: { variants: [variant], remaining: 2 } } }),
    );
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Написать Роману' }).click();
    await expect(sw).toContainText('1 из 2');
    await expect(page.getByRole('button', { name: 'Переписать с ИИ · 2' })).toBeVisible();
    await expectGates(page);
  });
});
