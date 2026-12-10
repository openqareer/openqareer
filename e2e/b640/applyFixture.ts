import type { Page } from '@playwright/test';
import { mockResponses, type ResponsesMockOptions } from './responsesFixture';

export const LETTER =
  'Здравствуйте!\n\nЗа пять лет я вырастила группу разработки с 3 до 9 человек.\n\nМарина Соколова';

export interface ApplyMock {
  readonly calls: string[];
}

export interface ApplyOptions extends ResponsesMockOptions {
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
  /** Сверка с макетом apply.html: вопросы работодателя «Ладога Логистик» с ответами из профиля. */
  readonly mockupQuestions?: boolean | 'hh';
}

export const ME = { id: 'me', fullName: 'Марина Соколова', roleTitle: null, companyName: null };
export const IGOR = {
  id: 'igor',
  fullName: 'Игорь Шаталов',
  roleTitle: 'CTO',
  companyName: 'Финтех Лаб',
};

/** B808: путь через знакомого — Игорь знает рекрутёра вакансии Анну. */
export function friendCircle() {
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

export function circles(vacancyId: string, withPath: boolean, viaFriend = false) {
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
export async function mockFriendMessages(page: Page, calls: string[]): Promise<void> {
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
export async function mockApply(page: Page, options: ApplyOptions = {}): Promise<ApplyMock> {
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
    const mockupQuestions = [
      { id: 'q1', text: 'Ожидаемая зарплата', required: true, kind: 'text' },
      { id: 'q2', text: 'Право работать в России', required: true, kind: 'text' },
      { id: 'q3', text: 'Опыт внедрения 1С:ERP', required: false, kind: 'text' },
      {
        id: 'q4',
        text: 'Когда готовы выйти',
        required: true,
        kind: 'choice',
        options: [
          'Сразу',
          'Через 2 недели',
          'Через месяц',
          'Через 2 месяца',
          'Через 3 месяца',
          'Позже',
        ],
      },
    ];
    const questions = options.mockupQuestions
      ? mockupQuestions
      : [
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
    const mockupProfile = [
      { questionId: 'q1', text: '280 000 ₽ в месяц на руки', source: 'Ожидания из вашего профиля' },
      { questionId: 'q2', text: 'Да, гражданство России', source: 'Из контактов вашего профиля' },
      { questionId: 'q3', text: 'Да, в трёх филиалах «Норд Строй»', source: 'Из опыта в профиле' },
    ];
    const fromProfile = options.mockupQuestions
      ? mockupProfile
      : [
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
      formUrl:
        options.questionnaire && options.mockupQuestions !== 'hh'
          ? 'https://boards.greenhouse.io/grinkod/jobs/77'
          : null,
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
