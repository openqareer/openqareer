import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { expectGates, GATES_WITHOUT_FIRST_SCREEN } from './gates';
import { expectLastActionReachable } from './lastActionReachable';
import { installDesktopApiTestBridge } from '../../scripts/desktop-api-test-bridge.mjs';
import { siteDraft, mockResponses, type ResponsesMockOptions } from './responsesFixture';

const SHOTS = process.env.B640_SHOTS;
const LETTER =
  'Здравствуйте!\n\nЗа пять лет я вырастила группу разработки с 3 до 9 человек.\n\nМарина Соколова';

interface ApplyMock {
  readonly calls: string[];
}

interface ApplyOptions extends ResponsesMockOptions {
  /** Сколько раз письмо не собирается, прежде чем собраться. */
  readonly failPitch?: number;
  /** Письмо отвечает «отклики закончились». */
  readonly quotaExhausted?: boolean;
  /** Сервер нашёл знакомого в компании. */
  readonly withPath?: boolean;
  /** У вакансии есть анкета работодателя. */
  readonly questionnaire?: boolean;
  /** B843: факты, на которых построено первое письмо. */
  readonly letterFacts?: readonly string[];
  /** Длинный список стран, как у настоящих анкет Greenhouse (B641). */
  readonly longChoice?: boolean;
  /** Письмо уже одобрено: сервер отдаёт одобрение с этим текстом. */
  readonly approvedBody?: string;
  /** Факты профиля изменились после одобрения. */
  readonly factsChanged?: boolean;
  /** Вместе с письмом одобрено общее резюме. */
  readonly approvedResume?: boolean;
  /** Длинный текст вакансии, как у настоящих на hh.ru (B645). */
  readonly longVacancy?: boolean;
  /** B808: знакомый Игорь знает рекрутёра Анну (o02g). */
  readonly viaFriend?: boolean;
}

const ME = { id: 'me', fullName: 'Марина Соколова', roleTitle: null, companyName: null };
const IGOR = { id: 'igor', fullName: 'Игорь Шаталов', roleTitle: 'CTO', companyName: 'Финтех Лаб' };

/** B808: путь через знакомого — Игорь знает рекрутёра вакансии Анну. */
import {
  applyBlock,
  applySheet,
  approveLetter,
  expectApplyStep,
  goApplyStep,
  openApplySheet,
  phone,
  pickRecipient,
  rewriteButton,
  toSend,
} from './applyPhone';

function friendCircle() {
  const anna = {
    id: 'rec-anna',
    fullName: 'Анна Ветрова',
    roleTitle: 'HRD',
    companyName: 'Гринкод',
  };
  return {
    circle: 2,
    state: 'available',
    message: '',
    paths: [
      {
        id: 'circle-2:igor:rec-anna',
        circle: 2,
        path: [ME, IGOR, anna],
        recipient: anna,
        evidence: ['работали вместе в «Финтех Лаб», 2021–2023'],
        strength: 'strong',
        source: 'manual',
        nextStep: 'ask_for_introduction',
        contactId: 'igor',
      },
    ],
  };
}

function circles(vacancyId: string, withPath: boolean, viaFriend = false) {
  const anna = { id: 'anna', fullName: 'Анна Ветрова', roleTitle: 'HRD', companyName: 'Гринкод' };
  return {
    vacancyId,
    companyKey: 'grinkod',
    companyName: 'Гринкод',
    vacancyTitle: 'Head of Engineering',
    circles: [
      {
        circle: 1,
        state: withPath ? 'available' : 'none',
        message: '',
        paths: withPath
          ? [
              {
                id: 'path-anna',
                circle: 1,
                path: [
                  { id: 'me', fullName: 'Марина Соколова', roleTitle: null, companyName: null },
                  anna,
                ],
                recipient: anna,
                evidence: [],
                strength: 'direct',
                source: 'manual',
                nextStep: 'write',
              },
            ]
          : [],
      },
      viaFriend ? friendCircle() : { circle: 2, state: 'none', message: '', paths: [] },
      { circle: 3, state: 'available', message: '', paths: [] },
    ],
    resume: { available: true, kind: 'master' },
    linkedinImport: { state: 'unknown', importedAt: null, importedCount: null },
  };
}

/** B808: сообщения знакомому (B698): черновик, одобрение, история. Платформа ничего не отправляет. */
async function mockFriendMessages(page: Page, calls: string[]): Promise<void> {
  const base = '**/api/v1/candidate/b640/contact-messages';
  const message = (kind: string) => ({
    id: `m-${kind}`,
    kind,
    text:
      kind === 'ask_introduction'
        ? 'Игорь, привет! Откликаюсь в Гринкод на Head of Engineering. Удобно ли познакомить с Анной Ветровой?'
        : 'Игорь, привет! Не порекомендуешь меня Анне Ветровой на Head of Engineering?',
    recipient: { name: 'Игорь Шаталов', linkedinUrl: 'https://www.linkedin.com/in/igor-shatalov' },
    createdAt: '2026-11-29T10:00:00.000Z',
  });
  await page.route(`${base}?contactId=*`, (route) =>
    route.fulfill({
      json: {
        data: {
          items: [
            {
              ...message('known_contact'),
              id: 'old',
              text: 'Игорь, давно не общались!',
              sentAt: '2026-10-03T10:00:00.000Z',
            },
          ],
        },
      },
    }),
  );
  await page.route(base, async (route) => {
    const body = route.request().postDataJSON() as { contactId: string; kind: string };
    calls.push(`message ${body.contactId} ${body.kind}`);
    await route.fulfill({ status: 201, json: { data: message(body.kind) } });
  });
  await page.route('**/api/v1/candidate/text-variants?*', (route) =>
    route.fulfill({ json: { data: { variants: [], remaining: 3 } } }),
  );
  await page.route(`${base}/*`, async (route) => {
    const body = route.request().postDataJSON() as { text: string };
    calls.push('message edit');
    await route.fulfill({ json: { data: { ...message('ask_introduction'), text: body.text } } });
  });
  await page.route(`${base}/*/approve`, async (route) => {
    calls.push('message approve');
    await route.fulfill({
      json: {
        data: {
          ...message('ask_introduction'),
          state: 'approved',
          approvedAt: new Date().toISOString(),
          openUrl: null,
        },
      },
    });
  });
}

/** Заглушки механик единого отклика поверх заглушек раздела «Отклики». */
async function mockApply(page: Page, options: ApplyOptions = {}): Promise<ApplyMock> {
  const calls: string[] = [];
  let failPitch = options.failPitch ?? 0;
  await mockResponses(page, options);
  const vacancyOf = (url: string) =>
    decodeURIComponent(new URL(url).pathname.split('/').at(-2) ?? '');

  await page.route('**/api/v1/candidate/b640/vacancies/*', (route) =>
    route.fulfill({
      status: 404,
      json: { error: { code: 'vacancy_not_found', message: 'Вакансия не найдена.' } },
    }),
  );
  await page.route('**/api/v1/candidate/vacancies/*/connection-circles', (route) =>
    route.fulfill({
      json: {
        data: circles(
          vacancyOf(route.request().url()),
          options.withPath === true,
          options.viaFriend === true,
        ),
      },
    }),
  );
  if (options.viaFriend) await mockFriendMessages(page, calls);
  await page.route('**/api/v1/candidate/vacancies/*/detail', (route) =>
    route.fulfill({
      json: {
        data: {
          id: vacancyOf(route.request().url()),
          description: options.longVacancy
            ? Array.from({ length: 80 }, (_, i) => `Пункт ${i + 1}: задачи и требования.`).join(
                '\n',
              )
            : 'Ищем руководителя для 3 команд платформы.\nЗадачи: переход на Kubernetes.',
          truncated: false,
          skills: [],
          responsibilities: [],
        },
      },
    }),
  );
  await page.route('**/api/v1/candidate/vacancies/*/pitch', async (route) => {
    const body = route.request().postDataJSON() as { tone?: string; recipient?: { name?: string } };
    calls.push(`pitch ${body.tone ?? ''} ${body.recipient?.name ?? ''}`.trim());
    if (options.quotaExhausted) {
      await route.fulfill({
        status: 402,
        json: { error: { code: 'quota_exhausted', message: 'Отклики закончились.' } },
      });
      return;
    }
    if (failPitch > 0) {
      failPitch -= 1;
      await route.fulfill({
        status: 503,
        json: { error: { code: 'unavailable', message: 'Сбой' } },
      });
      return;
    }
    await route.fulfill({
      json: {
        data: {
          vacancyId: vacancyOf(route.request().url()),
          emailPitch: { subject: 'Отклик', body: LETTER },
          linkedInNote: LETTER,
          contactMessage: LETTER,
          atsCoverLetter: LETTER,
          usedEvidenceIds: [...(options.letterFacts ?? [])],
          language: 'ru',
          resumeAvailable: true,
          resumeKind: 'master',
          generatedAt: new Date().toISOString(),
        },
      },
    });
  });
  if (options.quotaExhausted) {
    await page.route('**/api/v1/candidate/billing/quotas', (route) =>
      route.fulfill({
        json: {
          data: {
            plan: 'free',
            unlimited: false,
            period: null,
            quotas: [
              {
                key: 'applications',
                label: 'Отклики',
                limit: 20,
                used: 20,
                remaining: 0,
                upgradePlan: 'basic',
              },
            ],
            fitPercentLimit: null,
            applicationPeriod: {
              startedAt: '2026-12-01T00:00:00.000Z',
              endsAt: '2027-01-01T00:00:00.000Z',
              calendarMonth: true,
              sent: 20,
              invited: 3,
            },
          },
        },
      }),
    );
    await page.route('**/api/v1/candidate/applications/funnel', (route) =>
      route.fulfill({
        json: {
          data: {
            saved: 1,
            applied: 15,
            responded: 3,
            interview: 1,
            offer: 0,
            rejected: 1,
            archived: 0,
            opened: 0,
          },
        },
      }),
    );
  }
  const variants: Record<string, unknown>[] = [];
  await page.route('**/api/v1/candidate/text-variants**', (route) =>
    route.fulfill({ json: { data: { variants, remaining: 3 - variants.length } } }),
  );
  await page.route('**/api/v1/candidate/vacancies/*/pitch/variants', async (route) => {
    const body = route.request().postDataJSON() as { wish: { chips: string[]; text: string } };
    calls.push(`variant ${body.wish.chips.join(',')} ${body.wish.text}`.trim());
    if (variants.length >= 3) {
      await route.fulfill({
        status: 409,
        json: { error: { code: 'variant_limit_reached', message: 'Лимит' } },
      });
      return;
    }
    const text = `Здравствуйте!\n\nДругой вариант письма, короче.\n\nМарина Соколова — ${variants.length + 1}`;
    const variant = {
      id: `variant-${variants.length + 1}`,
      position: variants.length + 1,
      text,
      wish: body.wish,
      createdAt: new Date().toISOString(),
      payload: {
        emailPitch: { subject: 'Отклик', body: text },
        usedEvidenceIds: [`fact-v${variants.length + 1}`],
      },
    };
    variants.push(variant);
    await route.fulfill({
      status: 201,
      json: { data: { variant, variants, remaining: 3 - variants.length } },
    });
  });
  const formAnswers: { questionId: string; text: string }[] = [];
  let formSubmittedAt: string | null = null;
  const formView = (vacancyId: string) => {
    const questions = [
      { id: 'q1', text: 'Сколько человек было в вашей команде?', required: true, kind: 'text' },
      { id: 'q2', text: 'Ожидаемый уровень дохода?', required: true, kind: 'text' },
      { id: 'q3', text: 'Готовы ли к командировкам?', required: false, kind: 'text' },
      { id: 'q4', text: 'LinkedIn Profile', required: true, kind: 'text' },
      {
        id: 'q5',
        text: 'Country of residence',
        required: true,
        kind: 'choice',
        options: options.longChoice
          ? Array.from({ length: 255 }, (_, index) => `Country ${index}`)
          : ['Germany', 'Россия', 'Other'],
      },
    ];
    // Ответы из профиля сервер отдаёт уже подставленными, пока кандидат не сохранил свои.
    const fromProfile = [
      { questionId: 'q2', text: 'от 500 000 ₽', source: 'Ожидания из вашего профиля' },
      {
        questionId: 'q4',
        text: 'https://www.linkedin.com/in/msokolova',
        source: 'Из контактов вашего профиля',
      },
      { questionId: 'q5', text: 'Россия', source: 'Из контактов вашего профиля' },
    ];
    // Стёртый ответ хранится пустым: из профиля он больше не подставляется.
    const shown = [
      ...formAnswers.filter((answer) => answer.text),
      ...fromProfile
        .filter((item) => !formAnswers.some((answer) => answer.questionId === item.questionId))
        .map((item) => ({ questionId: item.questionId, text: item.text })),
    ];
    return {
      vacancyId,
      state: options.questionnaire ? 'ready' : 'none',
      formUrl: options.questionnaire ? 'https://boards.greenhouse.io/grinkod/jobs/77' : null,
      questions: options.questionnaire ? questions : [],
      vacancyTitle: 'Head of Engineering',
      vacancyCompany: 'Гринкод',
      answers: options.questionnaire ? shown : [],
      suggestions: fromProfile.filter((item) =>
        shown.some((answer) => answer.questionId === item.questionId && answer.text === item.text),
      ),
      answered: shown.length,
      total: options.questionnaire ? questions.length : 0,
      missingRequired: 0,
      readAt: null,
      submittedAt: formSubmittedAt,
    };
  };
  await page.route('**/api/v1/candidate/vacancies/*/questionnaire**', async (route) => {
    const parts = new URL(route.request().url()).pathname.split('/');
    const vacancyId = decodeURIComponent(parts[parts.indexOf('vacancies') + 1] ?? '');
    const method = route.request().method();
    if (method === 'PUT') {
      const body = route.request().postDataJSON() as { answers: typeof formAnswers };
      formAnswers.splice(0, formAnswers.length, ...body.answers);
      calls.push(`answers ${body.answers.map((answer) => answer.questionId).join(',')}`);
      for (const answer of body.answers)
        if (!answer.text) calls.push(`cleared ${answer.questionId}`);
    }
    if (method === 'POST') {
      formSubmittedAt = new Date().toISOString();
      calls.push('form submitted');
      await route.fulfill({ json: { data: { submittedAt: formSubmittedAt } } });
      return;
    }
    await route.fulfill({ json: { data: formView(vacancyId) } });
  });
  await page.route('**/api/v1/candidate/vacancies/*/letter-approvals/latest', async (route) => {
    calls.push('approval read');
    const iso = '2026-11-19T10:00:00.000Z';
    const approved = options.approvedBody
      ? {
          applicationId: 'a-draft',
          documentId: 'doc-1',
          approvedAt: '2026-11-19T10:00:00.000Z',
          status: 'approved',
          sent: false,
          resume: options.approvedResume
            ? { kind: 'general', versionId: null, documentId: 'doc-2', snapshotAt: iso }
            : null,
          subject: null,
          body: options.approvedBody,
          ...(options.factsChanged ? { factsChanged: true, profileChanged: true } : {}),
          variantId: null,
        }
      : null;
    await route.fulfill({ json: { data: { approval: approved } } });
  });
  await page.route('**/api/v1/candidate/vacancies/*/letter-draft', (route) =>
    route.fulfill({ json: { data: { savedAt: '2026-11-24T10:00:00.000Z', removed: true } } }),
  );
  await page.route('**/api/v1/candidate/vacancies/*/letter-resume', (route) =>
    route.fulfill({ json: { data: { ready: false } } }),
  );
  await page.route('**/api/v1/candidate/vacancies/*/letter-approvals', async (route) => {
    const body = route.request().postDataJSON() as {
      body: string;
      tone: string;
      usedEvidenceIds: readonly string[];
    };
    calls.push(`approve ${body.tone}`);
    calls.push(`facts ${body.usedEvidenceIds.join(',')}`);
    calls.push(`body ${body.body}`);
    await route.fulfill({
      json: {
        data: {
          applicationId: 'a-draft',
          documentId: 'doc-1',
          approvedAt: new Date().toISOString(),
          status: 'approved',
          sent: false,
          resume: null,
        },
      },
    });
  });
  await page.route('**/api/v1/candidate/vacancy-applications', async (route) => {
    if (route.request().method() !== 'POST') {
      await route.fulfill({ json: { data: [] } });
      return;
    }
    const body = route.request().postDataJSON() as { clusterId: string; status: string };
    calls.push(`sent ${body.clusterId} ${body.status}`);
    await route.fulfill({
      json: {
        data: {
          clusterId: body.clusterId,
          status: body.status,
          vacancy: { title: '', company: '', url: '', source: 'hh' },
          openedAt: null,
          appliedAt: new Date().toISOString(),
        },
      },
    });
  });
  return { calls };
}

async function open(
  page: Page,
  path: string,
  options: ApplyOptions & { keepPage?: boolean } = {},
): Promise<ApplyMock> {
  const mock = await mockApply(page, options);
  await page.goto(path, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('[data-b640-node="o02"]')).toBeVisible({ timeout: 15_000 });
  // 390: адрес без шага открывает страницу отклика; проверки ниже начинают с письма.
  if (phone(page) && !path.includes('step=') && options.keepPage !== true) {
    await openApplySheet(page, 'Письмо').catch(() => {});
  }
  return mock;
}

/** Одобренное резюме: кнопка блока от 768, на 390 — подпись строки. */
async function expectResumeDone(page: Page, done: boolean): Promise<void> {
  if (!phone(page)) {
    await expect(
      page.getByRole('button', { name: /^(Одобрить резюме|Резюме одобрено)$/u }),
    ).toHaveText(done ? 'Резюме одобрено' : 'Одобрить резюме');
    return;
  }
  const row = page.locator('.ap-row', { hasText: 'Резюме под эту вакансию' });
  await expect(row).toContainText('Резюме под эту вакансию');
  await expect(row.getByText('Одобрено')).toHaveCount(done ? 1 : 0);
}

/**
 * Длинная анкета на 390 — прокручиваемый лист: главная кнопка липнет к низу, а «Анкета отправлена»
 * лежит в конце прокрутки, поэтому правило «окно целиком» (modal_fit) к ней не применяется.
 */
const expectFormGates = (page: Page) =>
  expectGates(page, phone(page) ? { only: ['field_height'] } : {});

/** Действие листа «Что поменять» — по макету g06z. */
const wishSubmit = () => 'Сделать вариант';

test.describe('B657: единый экран отклика', () => {
  test('длинный текст вакансии прокручивается внутри и не растягивает страницу (B645)', async ({
    page,
  }, info) => {
    test.skip(info.project.name !== 'desktop-1440', 'проверка первого экрана ноутбука');
    await page.setViewportSize({ width: 1440, height: 790 });
    await open(page, '/app/responses/a-draft/letter', { longVacancy: true });
    await expect(approveLetter(page)).toBeVisible();
    const approve = await approveLetter(page).boundingBox();
    expect((approve?.y ?? 9999) + (approve?.height ?? 0)).toBeLessThanOrEqual(790);
    await page.getByRole('button', { name: 'Текст вакансии' }).click();
    const text = page.getByRole('region', { name: 'Текст вакансии' });
    await expect(text).toBeVisible();
    const box = await text.boundingBox();
    expect(box?.height ?? 9999).toBeLessThanOrEqual(790);
    const scrolls = await text.evaluate((node) => node.scrollHeight > node.clientHeight);
    expect(scrolls).toBe(true);
  });

  test('письмо: текст вакансии, тон, одобрение, отправка и «Я откликнулся»', async ({ page }) => {
    const mock = await open(page, '/app/responses/a-draft/letter');
    await expect(
      page.getByRole('heading', { name: phone(page) ? 'Проверьте письмо' : 'Письмо', exact: true }),
    ).toBeVisible();
    await expect(page.getByLabel('Текст письма')).toHaveValue(/вырастила группу разработки/u);
    await expectApplyStep(page, 'Письмо');
    await expectGates(page);

    if (phone(page)) await page.locator('.ls-chip summary').click();
    await page.getByLabel('Тон').selectOption('confident');
    await expect
      .poll(() => mock.calls.filter((call) => call.startsWith('pitch confident')).length)
      .toBe(1);
    await approveLetter(page).click();
    await expect(page.getByText('Письмо одобрено').first()).toBeVisible();
    expect(mock.calls).toContain('approve confident');
    await expect(page.getByLabel('Тон')).toBeDisabled();
    await expect(page.getByLabel('Текст письма')).toHaveAttribute('readonly', '');

    await toSend(page);
    await expect(page.getByRole('heading', { name: 'Отправьте отклик с hh.ru' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Открыть вакансию на сайте' })).toHaveAttribute(
      'href',
      'https://hh.ru/vacancy/1',
    );
    await expect(page.locator('.cb-t')).toContainText('вырастила группу разработки');
    const copy = (await page.locator('.cb-copy').first().boundingBox())!;
    expect([copy.width, copy.height]).toEqual([44, 44]);
    await expectGates(page);
    await page.getByRole('button', { name: 'Отправил' }).click();
    await expect(page.getByText('Отклик отмечен как отправленный')).toBeVisible();
    expect(mock.calls).toContain('sent cluster-a-draft applied');
    await expect(page.getByRole('link', { name: 'К отклику' })).toHaveAttribute(
      'href',
      '/app/responses/a-draft',
    );
  });

  test('одобренное письмо открывается своим текстом без новой сборки черновика', async ({
    page,
  }) => {
    const body = 'Одобренный текст письма для Гринкода.';
    const mock = await open(page, '/app/responses/a-draft/letter', { approvedBody: body });
    await expect(page.getByText('Письмо одобрено').first()).toBeVisible();
    await expect(page.getByLabel('Текст письма')).toHaveValue(body);
    await expect(page.getByText('Собираем письмо…')).toHaveCount(0);
    expect(mock.calls).toContain('approval read');
    expect(mock.calls.filter((call) => call.startsWith('pitch'))).toEqual([]);
  });

  test('письмо одобрено — шаг «Резюме» одобрен и на вкладке, и внутри (B678)', async ({ page }) => {
    await open(page, '/app/responses/a-draft/letter?step=send', {
      approvedBody: 'Готовый текст.',
      approvedResume: true,
    });
    await expectResumeDone(page, true);
    await goApplyStep(page, 'Резюме');
    const done = phone(page) ? 'К письму' : 'Резюме одобрено';
    await expect(page.getByRole('button', { name: done })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Одобрить резюме' })).toHaveCount(0);
  });

  test('письмо одобрено без резюме — шаг «Резюме» без галочки (B678)', async ({ page }) => {
    await open(page, '/app/responses/a-draft/letter', { approvedBody: 'Готовый текст.' });
    await expect(page.getByText('Письмо одобрено').first()).toBeVisible();
    await expectResumeDone(page, false);
  });

  test('«Изменить письмо», а черновик не собрался — одобренный текст остаётся в поле (B724)', async ({
    page,
  }) => {
    const body = 'Одобренный текст письма для Гринкода.';
    const mock = await open(page, '/app/responses/a-draft/letter', {
      approvedBody: body,
      failPitch: 1,
    });
    await page
      .getByRole('button', { name: phone(page) ? 'Изменить письмо' : 'Изменить', exact: true })
      .click();
    await expect.poll(() => mock.calls.filter((call) => call.startsWith('pitch')).length).toBe(1);
    await expect(page.getByText('Письмо не собралось')).toBeVisible();
    await expect(page.getByLabel('Текст письма')).toHaveValue(body);
    await expect(page.getByText('Собираем письмо…')).toHaveCount(0);
    await page.getByRole('button', { name: 'Повторить' }).click();
    await expect(page.getByText('Письмо не собралось')).toHaveCount(0);
    await expect(page.getByLabel('Текст письма')).toHaveValue(body);
  });

  test('факты профиля изменились — письмо не отправить, пока не пересобрано и не одобрено', async ({
    page,
  }) => {
    const body = 'CSAT с 23% до 68%.';
    await open(page, '/app/responses/a-draft/letter', { approvedBody: body, factsChanged: true });
    await expect(page.getByText('Факты профиля изменились')).toBeVisible();
    await expect(page.getByRole('button', { name: 'К отправке' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Пересобрать письмо' }).click();
    await expect(approveLetter(page)).toBeVisible();
    await expect(page.getByLabel('Текст письма')).not.toHaveValue(body);
  });

  test('путь с шапкой контекста: на 390 скрыт, шаги под верхней полосой (B721)', async ({
    page,
  }, testInfo) => {
    await open(page, '/app/responses/a-draft/letter');
    const crumbs = page.getByRole('navigation', { name: 'Путь' });
    const back = page.getByRole('link', { name: 'Вакансия', exact: true });
    const steps = page.getByRole('navigation', { name: 'Отклик' });
    if (testInfo.project.name === 'mobile-390') {
      await expect(crumbs).toBeHidden();
      // B843, макет g06: на 390 вкладок шагов нет, письмо и резюме — строки страницы.
      await expect(steps).toHaveCount(0);
    } else {
      // v2 apply.html: вместо пути оболочки — «‹ Вакансия» на странице.
      await expect(crumbs).toBeHidden();
      await expect(back).toHaveAttribute('href', /^\/app\/vacancies\//u);
    }
  });

  test('вход по id вакансии без карточки отклика', async ({ page }) => {
    await open(page, '/app/responses/cluster-from-list/letter');
    await expect(page.getByLabel('Текст письма')).toHaveValue(/Здравствуйте/u);
    await expect(page.getByLabel('Текст вакансии')).toContainText('переход на Kubernetes');
    if (phone(page)) {
      await expect(page.locator('.ctx-title').first()).toContainText(
        'Head of Engineering · Гринкод',
      );
    } else {
      await expect(page.getByRole('heading', { name: 'Отклик в Гринкод' })).toBeVisible();
      await expect(page.locator('.ap-hero p')).toContainText('Head of Engineering');
    }
  });

  test('площадка не определена — ни Getmatch, ни действий; затем сразу hh.ru (B678)', async ({
    page,
  }) => {
    await mockApply(page, { approvedBody: 'Готовый текст.' });
    const observedAt = '2026-11-24T10:00:00.000Z';
    const source = (sourceName: string, sourceUrl: string) => ({
      sourceType: 'json_api',
      sourceId: sourceName,
      sourceName,
      sourceUrl,
      observedAt,
    });
    const getmatch = source('Getmatch', 'https://getmatch.ru/vacancies/37138');
    const hh = source('hh.ru (страница поиска)', 'https://hh.ru/vacancy/139105692');
    const matchedReads: string[] = [];
    page.on('request', (request) => {
      if (/matched-vacancies/u.test(request.url())) matchedReads.push(request.url());
    });
    let release = () => undefined as void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/api/v1/candidate/b640/vacancies/cluster-from-list', async (route) => {
      await held;
      await route.fulfill({
        json: {
          data: {
            cluster: {
              id: 'cluster-from-list',
              canonicalTitle: 'Head of DevOps',
              canonicalCompany: 'ЭР-Телеком Холдинг',
              primaryUrl: getmatch.sourceUrl,
              sources: [getmatch, hh],
            },
            explanation: {},
          },
        },
      });
    });
    await page.goto('/app/responses/cluster-from-list/letter?step=send', {
      waitUntil: 'domcontentloaded',
    });
    const main = page.locator('[data-b640-node="o02"]');
    await expect(
      main.getByText(phone(page) ? 'Загружаем отклик' : 'Загружаем отклик…', { exact: true }),
    ).toBeVisible({ timeout: 15_000 });
    await expect(main.getByText(/getmatch/iu)).toHaveCount(0);
    await expect(main.locator('a, button')).toHaveCount(0);

    release();
    await expect(page.getByRole('heading', { name: 'Отправьте отклик с hh.ru' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Открыть вакансию на сайте' })).toHaveAttribute(
      'href',
      hh.sourceUrl,
    );
    expect(matchedReads).toEqual([]);
  });

  test('письмо через знакомого: адресат меняет письмо', async ({ page }) => {
    const mock = await open(page, '/app/responses/a-draft/letter', { withPath: true });
    await expect(page.getByLabel('Текст письма')).toHaveValue(/Здравствуйте/u);
    await pickRecipient(page, 'Анна Ветрова · знакомый');
    await expect.poll(() => mock.calls.some((call) => call.includes('Анна Ветрова'))).toBe(true);
  });

  test('B808 o02g: письмо через знакомого — цепочка, просьба, «Одобрить», сообщения', async ({
    page,
  }, testInfo) => {
    const mock = await open(page, '/app/responses/a-draft/letter', { viaFriend: true });
    await pickRecipient(page, 'Игорю Шаталову — попросить познакомить с Анной');
    const chain = page.getByRole('list', { name: 'Цепочка знакомств' });
    await expect(chain).toContainText('Игорь Шаталов');
    await expect(chain).toContainText('Анна Ветрова');
    await expect(page.getByLabel('Текст письма')).toHaveValue(/познакомить с Анной/u);
    expect(mock.calls).toContain('message igor ask_introduction');
    // 390 (g06z): история — по кнопке «Сообщения», поле письма в покое 14 px.
    if (phone(page)) {
      await expect(page.locator('.lt-msgs')).toHaveCount(0);
      await expect(page.getByLabel('Текст письма')).toHaveCSS('font-size', '14px');
      await page.getByRole('button', { name: 'Сообщения', exact: true }).click();
    }
    await expect(page.locator('.lt-msgs')).toContainText('Вы → Игорь Шаталов · 3 октября');
    await pickRecipient(page, 'Игорю Шаталову — рекомендовать вас Анне');
    await expect(page.getByLabel('Текст письма')).toHaveValue(/порекомендуешь/u);
    expect(mock.calls).toContain('message igor known_contact');
    expect(mock.calls.some((call) => call.startsWith('pitch') && call.includes('Игорь'))).toBe(
      false,
    );
    await page.getByLabel('Текст письма').fill('Игорь, привет! Познакомишь с Анной?');
    const approve = page.getByRole('button', { name: 'Одобрить', exact: true });
    if (SHOTS) {
      mkdirSync(SHOTS, { recursive: true });
      await page.screenshot({ path: `${SHOTS}/o02g-${testInfo.project.name}.png`, fullPage: true });
    }
    await approve.click();
    await expect.poll(() => mock.calls.includes('message approve')).toBe(true);
    await expect(page.getByRole('button', { name: 'Отправил' })).toBeVisible();
  });

  test('письмо не собралось: ошибка на месте и «Повторить»', async ({ page }) => {
    await open(page, '/app/responses/a-draft/letter', { failPitch: 1 });
    // От 768 резюме стоит на той же странице: ошибка письма проверяется в его блоке.
    const alerts = phone(page) ? page : applyBlock(page, 'Письмо');
    await expect(alerts.getByRole('alert')).toContainText('Письмо не собралось');
    await page.getByRole('button', { name: 'Повторить' }).click();
    await expect(page.getByLabel('Текст письма')).toHaveValue(/Здравствуйте/u);
  });

  test('отклики закончились: следующий тариф и «Отложить»', async ({ page }) => {
    await open(page, '/app/responses/a-draft/letter', {
      keepPage: true,
      quotaExhausted: true,
      plan: 'free',
    });
    await expect(
      page.getByRole('heading', { name: 'Отклики на декабрь закончились' }),
    ).toBeVisible();
    await expect(page.getByText('За месяц: 20 откликов, 3 приглашения.')).toBeVisible();
    // Макет t02: ни шагов, ни шапки отклика.
    await expect(page.getByRole('navigation', { name: 'Отклик', exact: true })).toHaveCount(0);
    await expect(page.locator('.ctx-head')).toHaveCount(0);
    await expect(
      page.getByRole('link', {
        name: 'Выбрать тариф с откликами',
      }),
    ).toHaveAttribute('href', '/app/account/billing');
    await expect(page.getByRole('link', { name: 'Отложить' })).toHaveAttribute(
      'href',
      '/app/responses',
    );
    await expectGates(page);
  });

  test('резюме: шаг открывается по адресу, без опыта ведёт в профиль', async ({ page }) => {
    await open(page, '/app/responses/a-draft/letter?step=resume', { applications: siteDraft() });
    await expectApplyStep(page, 'Резюме');
    // v2: страница с отступом 32 px от верхней полосы, как в макете apply.html.
    if (!phone(page)) {
      await expect(page.locator('[data-b640-node="o02"]')).toHaveCSS('padding-top', '32px');
    }
    await expect(
      page.getByRole('heading', { name: 'Резюме пока не из чего собрать' }),
    ).toBeVisible();
    await expect(page.getByRole('link', { name: 'Открыть профиль' })).toHaveAttribute(
      'href',
      '/app/profile',
    );
    await expectGates(page);
  });

  test('другой вариант: правка хранится у своего текста, в одобрение идут его факты', async ({
    page,
  }) => {
    const mock = await open(page, '/app/responses/a-draft/letter');
    const letter = page.getByLabel('Текст письма');
    await expect(letter).toHaveValue(/вырастила группу разработки/u);
    await letter.fill('Первое письмо, моя правка');
    await rewriteButton(page, 3).click();
    await page
      .getByRole('dialog', { name: 'Что поменять' })
      .getByRole('button', { name: wishSubmit(), exact: true })
      .click();
    await expect(letter).toHaveValue(/Другой вариант письма, короче/u);
    await letter.fill('Вариант, моя правка');
    const pager = page.getByRole('group', { name: 'Варианты письма' });
    await pager.getByRole('button', { name: 'Предыдущий вариант' }).click();
    await expect(letter).toHaveValue('Первое письмо, моя правка');
    await pager.getByRole('button', { name: 'Следующий вариант' }).click();
    await expect(letter).toHaveValue('Вариант, моя правка');

    await approveLetter(page).click();
    await expect(page.getByText('Письмо одобрено').first()).toBeVisible();
    expect(mock.calls).toContain('facts fact-v1');
    expect(mock.calls).toContain('body Вариант, моя правка');
  });

  test('другой вариант: пожелание, листание, предел в три', async ({ page }) => {
    const mock = await open(page, '/app/responses/a-draft/letter');
    const letter = page.getByLabel('Текст письма');
    await expect(letter).toHaveValue(/вырастила группу разработки/u);
    await expect(page.getByRole('group', { name: 'Варианты письма' })).toHaveCount(0);

    await rewriteButton(page, 3).click();
    const pop = page.getByRole('dialog', { name: 'Что поменять' });
    await expect(pop).toBeVisible();
    await expectGates(page, { only: ['modal_fit', 'field_height'] });
    // g06z на 390: поле пожелания с отступом 16 px.
    await expect(pop.getByLabel('Своё пожелание')).toHaveCSS(
      'padding-left',
      phone(page) ? '16px' : '12px',
    );
    await pop.getByRole('button', { name: 'Короче' }).click();
    await pop.getByLabel('Своё пожелание').fill('начать с результата');
    await pop.getByRole('button', { name: wishSubmit(), exact: true }).click();
    await expect(pop).toHaveCount(0);
    await expect(letter).toHaveValue(/Другой вариант письма, короче/u);
    expect(mock.calls).toContain('variant shorter начать с результата');

    const pager = page.getByRole('group', { name: 'Варианты письма' });
    await expect(pager).toContainText('2 из 2');
    await pager.getByRole('button', { name: 'Предыдущий вариант' }).click();
    await expect(letter).toHaveValue(/вырастила группу разработки/u);
    await expect(pager).toContainText('1 из 2');
    await expect(rewriteButton(page, 2)).toBeVisible();

    for (const left of [2, 1]) {
      await rewriteButton(page, left).click();
      await page
        .getByRole('dialog', { name: 'Что поменять' })
        .getByRole('button', { name: wishSubmit(), exact: true })
        .click();
      await expect(pager).toContainText(`${5 - left} из ${5 - left}`);
    }
    await expect(rewriteButton(page)).toHaveCount(0);
    await expectGates(page);

    await approveLetter(page).click();
    await expect(page.getByText('Письмо одобрено').first()).toBeVisible();
    await expect(pager).toHaveCount(0);
  });

  test('«Что поменять» закрывается по Esc и «Отмена»', async ({ page }) => {
    await open(page, '/app/responses/a-draft/letter');
    await rewriteButton(page).click();
    await expect(page.getByRole('dialog', { name: 'Что поменять' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Что поменять' })).toHaveCount(0);
    await rewriteButton(page).click();
    await page
      .getByRole('dialog', { name: 'Что поменять' })
      .getByRole('button', { name: 'Отмена' })
      .click();
    await expect(page.getByRole('dialog', { name: 'Что поменять' })).toHaveCount(0);
  });

  test('анкета от 768: ответы строками, выбор чипами, отметка об отправке', async ({ page }) => {
    test.skip(phone(page), 'на 390 анкета — лист со своими проверками');
    const mock = await open(page, '/app/responses/a-draft/letter?step=form', {
      questionnaire: true,
    });
    await expectApplyStep(page, 'Анкета');
    const salary = page.locator('.ap-q', { hasText: 'Ожидаемый уровень дохода?' });
    await expect(salary).toContainText('от 500 000 ₽');
    await expect(page.locator('.ap-q', { hasText: 'LinkedIn Profile' })).toContainText(
      'https://www.linkedin.com/in/msokolova',
    );
    const country = page.getByRole('group', { name: 'Ваш ответ: Country of residence' });
    await expect(country.getByRole('button', { name: 'Россия' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    const first = page.getByLabel('Ваш ответ: Сколько человек было в вашей команде?');
    await first.fill('9 человек');
    await first.blur();
    await expect.poll(() => mock.calls.some((call) => /^answers .*q1/u.test(call))).toBe(true);
    await country.getByRole('button', { name: 'Germany' }).click();
    await expect.poll(() => mock.calls.some((call) => call.includes('q5'))).toBe(true);
    // Стёртый ответ из профиля уходит на сервер пустым и после перезагрузки не возвращается.
    await page.getByRole('button', { name: 'Изменить ответ: Ожидаемый уровень дохода?' }).click();
    const field = page.getByLabel('Ваш ответ: Ожидаемый уровень дохода?');
    await field.fill('');
    await field.blur();
    await expect.poll(() => mock.calls.includes('cleared q2')).toBe(true);
    await page.reload();
    await expect(page.getByLabel('Ваш ответ: Ожидаемый уровень дохода?')).toHaveValue('');
    await expect(
      page.getByRole('link', { name: 'Анкета на сайте ↗' }).locator('visible=true').first(),
    ).toHaveAttribute('href', 'https://boards.greenhouse.io/grinkod/jobs/77');
    await expectGates(page);
    await page.getByRole('button', { name: 'Анкета отправлена' }).click();
    await expect(page.getByText('Анкета отмечена как отправленная')).toBeVisible();
    expect(mock.calls).toContain('form submitted');
  });

  test('анкета работодателя: ответы, подсказка из профиля, копирование и отметка', async ({
    page,
  }) => {
    test.skip(!phone(page), 'лист анкеты на 390');
    const mock = await open(page, '/app/responses/a-draft/letter?step=form', {
      questionnaire: true,
    });
    await expectApplyStep(page, 'Анкета');
    // Ответы из профиля уже подставлены: доход, ссылка и страна; выбор — из вариантов работодателя.
    await expect(page.getByRole('heading', { name: '3 ответа из 5 готовы' })).toBeVisible();
    await expect(page.getByLabel('Ваш ответ: Ожидаемый уровень дохода?')).toHaveValue(
      'от 500 000 ₽',
    );
    await expect(page.getByLabel('Ваш ответ: LinkedIn Profile')).toHaveValue(
      'https://www.linkedin.com/in/msokolova',
    );
    // B703: вопрос с выбором — переключатели вариантов работодателя, а не поле.
    const country = page.getByRole('radiogroup', { name: 'Ваш ответ: Country of residence' });
    await expect(country.getByRole('radio')).toHaveCount(3);
    await expect(country.getByRole('radio', { name: 'Россия' })).toBeChecked();
    await expect(country.locator('select')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Откуда ответ' })).toHaveCount(3);
    await expect(page.getByText('необязательный')).toHaveCount(1);
    await expectFormGates(page);

    const first = page.getByLabel('Ваш ответ: Сколько человек было в вашей команде?');
    await first.fill('9 человек');
    await first.blur();
    await expect.poll(() => mock.calls.some((call) => /^answers .*q1/u.test(call))).toBe(true);
    await expect(page.getByRole('heading', { name: '4 ответа из 5 готовы' })).toBeVisible();
    await country.getByRole('radio', { name: 'Germany' }).check();
    await expect.poll(() => mock.calls.some((call) => call.includes('q5'))).toBe(true);
    await expect(page.getByRole('button', { name: 'Откуда ответ' })).toHaveCount(2);
    // Стёртый ответ из профиля уходит на сервер пустым и после перезагрузки не возвращается.
    const salary = page.getByLabel('Ваш ответ: Ожидаемый уровень дохода?');
    await salary.fill('');
    await salary.blur();
    await expect.poll(() => mock.calls.includes('cleared q2')).toBe(true);
    await page.reload();
    await expect(page.getByLabel('Ваш ответ: Ожидаемый уровень дохода?')).toHaveValue('');
    await expect(page.getByLabel('Ваш ответ: LinkedIn Profile')).toHaveValue(
      'https://www.linkedin.com/in/msokolova',
    );
    // На 390 боковая панель скрыта: та же ссылка стоит в блоке действий под вопросами.
    await expect(
      page.getByRole('link', { name: 'Анкета на сайте ↗' }).locator('visible=true').first(),
    ).toHaveAttribute('href', 'https://boards.greenhouse.io/grinkod/jobs/77');
    await page.getByRole('button', { name: 'Анкета отправлена' }).click();
    await expect(page.getByText('Анкета отмечена как отправленная')).toBeVisible();
    expect(mock.calls).toContain('form submitted');
  });

  test('B641: длинный список стран — поиск, «Показать ещё», цели 44 px', async ({ page }) => {
    const mock = await open(page, '/app/responses/a-draft/letter?step=form', {
      questionnaire: true,
      longChoice: true,
    });
    // От 768 готовый ответ читается строкой, список открывается по «Изменить».
    if (!phone(page)) {
      await page.getByRole('button', { name: 'Изменить ответ: Country of residence' }).click();
    }
    const country = page.getByRole('radiogroup', { name: 'Ваш ответ: Country of residence' });
    // 20 вариантов страницы и сохранённый ответ вне списка.
    await expect(country.getByRole('radio')).toHaveCount(21);
    const search = page.getByRole('searchbox', { name: /Найти вариант/u });
    const more = page.getByRole('button', { name: 'Показать ещё' });
    // Рамка и фон поиска — у обёртки `.search`, как в фильтрах макета.
    const box = page.locator('.qa .search');
    await expect(box).toHaveCSS('border-top-width', '1px');
    await expect(search).toHaveCSS('border-top-width', '0px');
    await expect(search).toHaveCSS('font-size', '14px');
    for (const target of [box, more, country.locator('label').first()]) {
      expect((await target.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
    await expectFormGates(page);
    await more.click();
    await expect(country.getByRole('radio')).toHaveCount(41);
    await search.fill('country 254');
    await country.getByRole('radio', { name: 'Country 254' }).check();
    await expect(country.getByRole('radio')).toHaveCount(1);
    await expect.poll(() => mock.calls.some((call) => call.includes('q5'))).toBe(true);
    await search.fill('zzz');
    await expect(page.getByText('Ничего не нашлось')).toBeVisible();
  });

  test('без анкеты вкладки «Анкета» нет, адрес шага ведёт к письму', async ({ page }) => {
    await open(page, '/app/responses/a-draft/letter?step=form');
    const title = phone(page) ? 'Проверьте письмо' : 'Письмо';
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Вопросы работодателя' })).toHaveCount(0);
  });

  test('B708 в приложении: окна hh.ru нет — открывается само; вход просит только страница входа', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-1440', 'приложение только на компьютере');
    await page.addInitScript(installDesktopApiTestBridge);
    await page.addInitScript(() => {
      localStorage.setItem('openqareer_session_token', 'desktop-e2e-session');
      const calls: string[] = [];
      (window as unknown as { __hhCalls: string[] }).__hhCalls = calls;
      (window as unknown as { __TAURI_INTERNALS__: Record<string, unknown> }).__TAURI_INTERNALS__ =
        {
          invoke: (command: string, args?: { url?: string }) => {
            calls.push(args?.url ? `${command} ${args.url}` : command);
            // Окна сессии hh.ru нет, пока его не открыли; в нём — страница входа.
            if (command === 'inspect_connector_session_page') {
              if (!calls.includes('open_connector_session'))
                return Promise.reject('session_window_missing');
              return Promise.resolve({
                ready: true,
                url: 'https://hh.ru/account/login',
                signedInApplicant: false,
                login: true,
                otp: false,
                captcha: false,
              });
            }
            if (command === 'open_connector_session') {
              return Promise.resolve({ opened: true, label: 'connector-hh', reason: null });
            }
            return Promise.resolve(null);
          },
        };
    });
    await page.route('**/api/v1/candidate/hh/resumes*', (route) =>
      route.fulfill({ json: { data: null } }),
    );
    await open(page, '/app/responses/a-draft/letter');
    await approveLetter(page).click();
    await toSend(page);
    await expect(
      page.getByRole('heading', { name: 'Всё одобрено — можно отправлять' }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Отправить отклик' })).toBeDisabled();

    // От 768 такая же кнопка стоит и в карточке резюме: берём кнопку отправки.
    const sending = phone(page) ? page : applyBlock(page, 'Отправка');
    await sending.getByRole('button', { name: 'Выбрать резюме' }).click();
    const sheet = page.getByRole('dialog', { name: 'Каким резюме откликаться' });
    await expect(sheet.getByText('Нужен вход в hh.ru')).toBeVisible({ timeout: 15_000 });
    await expect(sheet.getByText('не прочитался')).toHaveCount(0);
    const retry = sheet.getByRole('button', { name: 'Прочитать снова' });
    const box = await retry.boundingBox();
    expect(box && box.width > box.height).toBe(true);
    expect(box!.height).toBeLessThan(80);
    await expectGates(page);

    await sheet.getByRole('button', { name: 'Войти в hh.ru' }).click();
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            (window as unknown as { __hhCalls: string[] }).__hhCalls.filter(
              (call) => call === 'open_connector_session',
            ).length,
        ),
      )
      .toBe(2);
  });

  test('B678 в приложении: строки отправки и разбор резюме hh.ru — по макету', async ({ page }) => {
    await page.addInitScript(installDesktopApiTestBridge);
    await page.addInitScript(() => {
      localStorage.setItem('openqareer_session_token', 'desktop-e2e-session');
      const list =
        '<a href="/resume/abc1">Руководитель разработки</a><a href="/resume/abc2">Ведущий разработчик Go</a>';
      (window as unknown as { __TAURI_INTERNALS__: Record<string, unknown> }).__TAURI_INTERNALS__ =
        {
          invoke: (command: string, args?: { request?: { url?: string } }) => {
            if (command === 'is_connector_session_open') return Promise.resolve(true);
            if (command === 'inspect_connector_session_page')
              return Promise.resolve({
                ready: true,
                url: 'https://hh.ru/applicant/resumes',
                signedInApplicant: true,
                login: false,
                otp: false,
                captcha: false,
              });
            if (command === 'read_connector_session_page')
              return Promise.resolve({
                ok: true,
                url: args?.request?.url,
                body: args?.request?.url?.includes('/resume/')
                  ? '<div data-qa="resume-block-title-position">Руководитель</div>'
                  : list,
              });
            return Promise.resolve(null);
          },
        };
    });
    // Общая заглушка API ставится в open: маршруты hh.ru — после неё.
    await open(page, '/app/responses/a-draft/letter');
    const selected = {
      id: 'abc1',
      title: 'Руководитель разработки',
      text: 'Опыт',
      sections: {
        title: 'Руководитель',
        about: '',
        skills: [],
        places: [
          { employer: 'Финтех Лаб', title: 'Руководитель', period: '2021', text: 'Вёл платформу.' },
        ],
      },
    };
    const snapshot = { resumes: [{ id: 'abc1', title: selected.title }], selected, readAt: 'x' };
    await page.route('**/api/v1/candidate/hh/resumes*', (route) =>
      route.fulfill({ json: { data: snapshot } }),
    );
    // M7-1: разбор открывается из листа выбора — «Продолжить» сохраняет выбор под вакансию.
    await page.route('**/api/v1/candidate/hh/resumes/choice', (route) =>
      route.fulfill({ json: { data: snapshot } }),
    );
    await page.route('**/api/v1/candidate/hh/resumes/edits**', (route) =>
      route.fulfill({
        json: {
          data: {
            resumeId: 'abc1',
            vacancyId: 'v',
            edits: [
              { id: 'title', section: 'title', was: 'Руководитель', now: 'Head of Engineering' },
              {
                id: 'about',
                section: 'about',
                was: 'Руковожу 5 лет.',
                now: 'Пять лет руковожу.',
                variantOf: { vacancyId: 'v', subjectId: 'b'.repeat(64) },
              },
            ],
          },
        },
      }),
    );
    const variant = {
      id: 'x1',
      position: 1,
      text: 'Веду разработку пять лет.',
      payload: null,
      wish: { chips: [], text: '' },
      createdAt: '2026-11-24T00:00:00.000Z',
    };
    await page.route('**/api/v1/candidate/text-variants?kind=resume**', (route) =>
      route.fulfill({ json: { data: { variants: [], remaining: 3 } } }),
    );
    await page.route('**/api/v1/candidate/hh/resumes/edits/variants', (route) =>
      route.fulfill({
        status: 201,
        json: { data: { variant, variants: [variant], remaining: 2 } },
      }),
    );
    await page.route('**/api/v1/candidate/hh/resumes/review**', (route) =>
      route.fulfill({
        json: {
          data: {
            vacancyId: 'v',
            requirements: [],
            recommendedId: null,
            resumes: ['abc1', 'abc2'].map((resumeId, index) => ({
              resumeId,
              title: '',
              status: 'fits',
              matched: [],
              missing: [],
              editCount: index ? 0 : 2,
            })),
          },
        },
      }),
    );
    await approveLetter(page).click();
    await toSend(page);

    const rows = page.locator('.ap-parts > li.row');
    await expect(rows).toHaveCount(2);
    await expect(rows.last().locator('.tag')).toBeVisible();
    for (const row of await rows.all()) {
      const box = (await row.boundingBox())!;
      const tag = (await row.locator('> .tag').boundingBox())!;
      expect(Math.abs(box.x + box.width - tag.x - tag.width)).toBeLessThan(1.5);
    }
    await expect(rows.first()).toHaveCSS('border-bottom-width', '1px');
    // На 390 это лист: страницу под ним накрывает фон, меряется само окно.
    if (!phone(page)) await expectLastActionReachable(page);
    await page.getByRole('button', { name: /^Письмо · одобрено/u }).click();
    await expect(page.getByLabel('Текст письма')).toBeVisible();
    await toSend(page);

    await page.getByRole('button', { name: 'Резюме hh.ru «Руководитель разработки»' }).click();
    const next = page.getByRole('dialog').getByRole('button', { name: 'Продолжить' });
    await expect(next.locator('svg')).toHaveCount(1, { timeout: 15_000 });
    // M7-1: на a01 отметки «N правки» нет, разбор открывается из листа выбора.
    await expect(page.locator('.ap-parts .res-act')).toHaveCount(0);
    await next.click();
    const applyAll = page.getByRole('button', { name: 'Применить все на hh.ru' });
    const switcher = page.getByRole('radio', { name: 'Руководитель разработки' });
    // g06z: на 390 переключателя нет, резюме меняют в листе отправки.
    if (phone(page)) await expect(switcher).toHaveCount(0);
    else await expect(switcher).toBeChecked();
    await expect(applyAll).toBeInViewport();
    const section = (await page.locator('.hh2-sec').first().boundingBox())!;
    const main = (await page.locator('[data-b640-node="o02"]').boundingBox())!;
    expect(section.width).toBeGreaterThan(main.width * 0.85);
    // a01c: значок без окна у «О себе», у должности его нет; вариант встаёт на место.
    const other = page.getByRole('button', { name: 'Другой вариант', exact: true });
    await expect(other).toHaveCount(1);
    const size = (await other.boundingBox())!;
    const copy = (await other
      .locator('xpath=preceding-sibling::button[@aria-label="Скопировать"]')
      .boundingBox())!;
    expect(size).toMatchObject({ width: copy.width, height: copy.height, y: copy.y });
    await other.click();
    await expect(
      page.getByText('Веду разработку пять лет.').filter({ visible: true }),
    ).toBeVisible();
    await expect(page.getByRole('group', { name: 'Варианты правки' })).toContainText('2 из 2');
    const acts = (await page.locator('.hh2-acts:visible').last().boundingBox())!;
    const sugg = (await page.locator('.hh2-sugg:visible').last().boundingBox())!;
    expect(acts.x + acts.width).toBeLessThanOrEqual(sugg.x + sugg.width + 0.5);
    await page.getByRole('button', { name: 'Предыдущий вариант' }).click();
    await expect(page.getByText('Пять лет руковожу.').filter({ visible: true })).toBeVisible();
    await page.mouse.move(0, 0);
    // На 390 это лист: страницу под ним накрывает фон, меряется само окно.
    if (!phone(page)) await expectLastActionReachable(page);
    await expectGates(page);
  });

  test('отправка без одобренного письма возвращает к письму', async ({ page }) => {
    await open(page, '/app/responses/a-draft/letter?step=send');
    await expect(page.getByRole('heading', { name: 'Сначала одобрите письмо' })).toBeVisible();
    await page.getByRole('button', { name: 'К письму' }).click();
    if (phone(page)) {
      await expect(page.getByRole('heading', { name: 'Проверьте письмо' })).toBeVisible();
    } else {
      // Письмо на той же странице: переход ставит на него фокус.
      await expect(applyBlock(page, 'Письмо')).toBeFocused();
    }
  });

  test('снимки единого отклика для сверки с макетами', async ({ page }, testInfo) => {
    test.skip(!SHOTS, 'снимки снимаются по запросу: B640_SHOTS=1');
    mkdirSync('.s13-shots', { recursive: true });
    const desktop = testInfo.project.name === 'desktop-1440';
    const widths = desktop ? [1440, 1176] : [390];
    await mockApply(page);
    await page.goto('/app/responses/a-draft/letter', { waitUntil: 'domcontentloaded' });
    for (const theme of ['light', 'dark'] as const) {
      await page.evaluate((value) => window.localStorage.setItem('oq_b640_theme', value), theme);
      await page.goto('/app/responses/a-draft/letter', { waitUntil: 'domcontentloaded' });
      await expect(page.getByLabel('Текст письма')).toHaveValue(/Здравствуйте/u);
      for (const width of widths) {
        await page.setViewportSize({ width, height: desktop ? 900 : 844 });
        await page.screenshot({
          path: `.s13-shots/o02-pismo-${width}-${theme}.png`,
          fullPage: true,
        });
      }
    }
  });
});

const fact = (id: string, statement: string, confirmed: boolean) => ({
  id,
  kind: 'fact',
  domain: 'outcome',
  statement,
  confidence: confirmed ? 'candidate-confirmed' : 'candidate-reported',
  sourceMessageIds: [],
});

/** Очередь «отправьте сами»: вакансия на сайте компании, всё собрано. */
async function mockManualItem(page: Page) {
  const closed: string[] = [];
  const item = {
    vacancyId: 'cluster-a-draft',
    applicationId: 'a-draft',
    title: 'Head of Engineering',
    company: 'Гринкод',
    url: 'https://acme.myworkdayjobs.com/job/1',
    reason: 'account_required',
    host: 'acme.myworkdayjobs.com',
    state: 'ready',
    preparing: false,
    missingAnswers: 0,
    letter: LETTER,
    createdAt: new Date().toISOString(),
  };
  await page.route('**/api/v1/candidate/manual-applications**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (route.request().method() === 'POST') {
      closed.push(path.split('/').at(-1) ?? '');
      await route.fulfill({ json: { data: { applicationId: 'a-draft' } } });
      return;
    }
    const list = path.endsWith('/manual-applications');
    await route.fulfill({ json: { data: list ? [item] : item } });
  });
  return { item, closed };
}

test.describe('B843: окно отклика на 390 по макету g06', () => {
  test.beforeEach(({ page }) => {
    test.skip(!phone(page), 'только 390');
  });

  test('факты письма: «Верно» подтверждает, кнопка отклика ждёт письмо', async ({ page }) => {
    const memory = [
      fact('f1', 'Вырастила группу разработки с 3 до 9 человек', true),
      fact('f2', 'Перевела платформу на Kubernetes', false),
    ];
    await mockApply(page, { letterFacts: ['f1', 'f2'] });
    await page.route('**/api/v1/candidate/me?memoryOffset=*', (route) =>
      route.fulfill({ json: { data: { candidate: { id: 'c1' }, memory, turns: [] } } }),
    );
    const changes: unknown[] = [];
    await page.route('**/api/v1/candidate/memory/f2', async (route) => {
      changes.push(route.request().postDataJSON());
      memory[1] = fact('f2', 'Перевела платформу на Kubernetes', true);
      await route.fulfill({ json: { data: { ok: true } } });
    });
    await page.goto('/app/responses/a-draft/letter', { waitUntil: 'domcontentloaded' });
    const facts = page.getByRole('region', { name: 'Проверьте факты' });
    await expect(facts.getByRole('listitem')).toHaveCount(2, { timeout: 15_000 });
    const send = page.getByRole('button', { name: 'Откликнуться', exact: true });
    await expect(send).toBeDisabled();
    await expect(page.getByText('Осталось одобрить письмо и резюме')).toBeVisible();
    const box = (await send.boundingBox())!;
    const nav = (await page.locator('.bottomnav').boundingBox())!;
    expect(nav.y - (box.y + box.height)).toBeGreaterThanOrEqual(8);
    expect(nav.y - (box.y + box.height)).toBeLessThanOrEqual(12);
    await facts.getByRole('button', { name: 'Верно' }).click();
    await expect(facts.getByRole('button', { name: 'Верно' })).toHaveCount(0);
    expect(changes).toEqual([{ action: 'confirm' }]);

    await openApplySheet(page, 'Письмо');
    await approveLetter(page).click();
    await expect(page.getByText('Письмо одобрено').first()).toBeVisible();
    await applySheet(page, 'Письмо').getByRole('button', { name: 'Закрыть' }).click();
    await expect(send).toBeEnabled();
    await send.click();
    await expect(applySheet(page, 'Отправка')).toBeVisible();
  });

  test('сайт компании: блоки на странице, кнопка ведёт на сайт и открывает отметку', async ({
    page,
  }) => {
    await mockApply(page, { questionnaire: true, applications: siteDraft() });
    const { item } = await mockManualItem(page);
    await page.context().route('https://acme.myworkdayjobs.com/**', (route) => route.abort());
    await page.goto('/app/responses/a-draft/letter', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.ap-inline')).toHaveCount(3, { timeout: 15_000 });
    await expect(page.locator('.ap-row')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Одобрить' }).first()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Письмо', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Скопировать письмо' })).toBeVisible();
    await page.getByRole('button', { name: 'Изменить', exact: true }).click();
    await expect(page.getByLabel('Текст письма')).toBeFocused();
    const answered = page.locator('.ap-q', { hasText: 'Ожидаемый уровень дохода?' });
    await expect(answered).toContainText('от 500 000 ₽');
    await answered.getByRole('button', { name: /^Изменить ответ/u }).click();
    await expect(answered.getByRole('textbox')).toBeFocused();
    const country = page.getByRole('group', { name: 'Ваш ответ: Country of residence' });
    await expect(country.getByRole('button', { name: 'Россия' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expectGates(page);
    const send = page.locator('.ap-send .btn');
    await expect(send).toHaveText('Откликнуться');
    await expect(send).toHaveAttribute('href', item.url);
    const box = (await send.boundingBox())!;
    const nav = (await page.locator('.bottomnav').boundingBox())!;
    expect(nav.y - (box.y + box.height)).toBeGreaterThanOrEqual(8);
    expect(nav.y - (box.y + box.height)).toBeLessThanOrEqual(12);
    const popup = page.waitForEvent('popup');
    await send.click();
    await (await popup).close();
    await expect(applySheet(page, 'Отправка')).toBeVisible();
  });
});

test.describe('B843: состояния окна отклика на 390 по макету g06z', () => {
  test('письмо не собралось: «Повторить» с обводкой под текстом ошибки', async ({ page }) => {
    test.skip(!phone(page), 'только 390');
    await open(page, '/app/responses/a-draft/letter', { failPitch: 1 });
    const line = page.getByRole('alert');
    const retry = line.getByRole('button', { name: 'Повторить' });
    await expect(line).toHaveCSS('font-size', '13px');
    await expect(retry).toHaveCSS('background-color', 'oklch(1 0 0)');
    await expect(retry).toHaveCSS('border-radius', '12px');
    const text = (await line.locator('span').boundingBox())!;
    const box = (await retry.boundingBox())!;
    expect(box.height).toBe(44);
    expect(box.y).toBeGreaterThan(text.y + text.height);
  });
});

test.describe('Отклик, который кандидат отправляет сам (B787)', () => {
  test('очередь в «Откликах», всё собрано, «Отправлено» записывает отклик', async ({
    page,
  }, testInfo) => {
    await mockApply(page, { questionnaire: true });
    const { item, closed } = await mockManualItem(page);
    await page.goto('/app/responses', { waitUntil: 'domcontentloaded' });
    const row = page.locator('[data-response-id="a-draft"]');
    await expect(row).toContainText('Нужен аккаунт на acme.myworkdayjobs.com');
    await expectGates(page, { only: GATES_WITHOUT_FIRST_SCREEN });
    // B843: на 390 действие строки — в раскрытой ячейке.
    if ((page.viewportSize()?.width ?? 0) < 768) {
      await row.getByRole('button', { name: /Head of Engineering/u }).click();
      await page.locator('#otklik-a-draft').getByRole('link', { name: 'Отправить' }).click();
    } else {
      await row.getByRole('link', { name: 'Отправить' }).click();
    }

    await expect(page.locator('#w-title')).toHaveText('Нужен аккаунт на acme.myworkdayjobs.com');
    const list = page.getByRole('list', { name: 'Резюме, письмо и ответы' });
    await expect(list).toContainText('За пять лет я вырастила группу');
    await expect(list).toContainText('от 500 000 ₽');
    await expect(page.getByRole('link', { name: 'Открыть вакансию' })).toHaveAttribute(
      'href',
      item.url,
    );
    // Обязательный вопрос без ответа: сначала ответить.
    await page.getByRole('button', { name: 'Ответить · 1 вопрос' }).click();
    await page.getByLabel('Ваш ответ: Сколько человек было в вашей команде?').fill('9 человек');
    await goApplyStep(page, 'Отправка');
    await expect(list).toContainText('9 человек');
    const box = await list
      .locator('.cb-item')
      .first()
      .evaluate((node) => {
        const style = getComputedStyle(node);
        return [style.display, style.padding, style.gap, style.borderTopWidth];
      });
    // Макет o04d: отступ и промежуток 12 px, край 1 px.
    expect(box).toEqual(['flex', '12px', '12px', '1px']);
    await expectGates(page);
    if (SHOTS) {
      mkdirSync(SHOTS, { recursive: true });
      await page.screenshot({
        path: `${SHOTS}/manual-${testInfo.project.name}.png`,
        fullPage: true,
      });
    }
    await page.getByRole('button', { name: 'Отправил' }).click();
    await expect(page.getByText('Отклик отмечен как отправленный')).toBeVisible();
    expect(closed).toEqual(['sent']);
  });
});
