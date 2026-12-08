import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { openCareer } from './careerFixture';
import { expectGates } from './gates';
import { baseRun, openSkillCheck, type SkillOptions } from './skillCheckFixture';

const SHOTS = process.env.B640_SHOTS;
const PATH = '/app/career/skills';
const node = (page: Page, code: string) =>
  page.locator(`[data-b640-node="${code}"]:not([data-b640-state]), [data-b640-state="${code}"]`);

// C9: шире 767 px экран построен по career-skills.html, на 390 — прежний.
const wide = (page: Page) => (page.viewportSize()?.width ?? 0) >= 768;
const submit = (page: Page) => (wide(page) ? 'Проверить ответ' : 'Ответить');
const accepted = (page: Page) =>
  wide(page) ? 'Ответ засчитан: 3 пункта из 3' : 'Раскрыты все 3 пункта';

async function expectQuestion(page: Page, label: string, number: number) {
  const screen = node(page, 'c04');
  if (wide(page)) {
    await expect(screen.locator('.sk-head span')).toHaveText([label, `Вопрос ${number} из 6`]);
    return;
  }
  await expect(screen.getByText(`${label} · вопрос ${number} из 6`)).toBeVisible();
}

/**
 * B839 c04 на 390 (макет career-skills): «Ответить» — закреплённая пилюля 50 px над нижним меню,
 * слева и справа по 12 px; «Пропустить» остаётся в потоке.
 */
async function expectDockLikeMockup(page: Page, screen: ReturnType<typeof node>) {
  if ((page.viewportSize()?.width ?? 0) >= 768) return;
  const answer = await screen.getByRole('button', { name: 'Ответить' }).boundingBox();
  expect(answer).toBeTruthy();
  if (!answer) return;
  expect(answer.height).toBeGreaterThanOrEqual(48);
  expect(answer.x).toBeCloseTo(12, 0);
  expect(answer.x + answer.width).toBeCloseTo(378, 0);
}

test.describe('B653: «Карьера» — проверка навыков C04', () => {
  test('C4: старт по роли, кейс, итог C4b и следующий кейс; гейты', async ({ page }) => {
    const calls = await openSkillCheck(
      page,
      `${PATH}?role=${encodeURIComponent('Руководитель разработки')}`,
      {
        ready: true,
      },
    );
    const screen = node(page, 'c04');
    // Без промежуточного экрана: первый вопрос открывается сразу (B645, макет C4).
    await expectQuestion(page, 'Управление сроками', 5);
    expect(calls.posts[0]).toEqual({ path: 'start', body: { role: 'Руководитель разработки' } });
    await expect(screen.getByRole('button', { name: 'Начать проверку' })).toHaveCount(0);
    if (wide(page)) {
      await expect(screen.getByText('Оценим ответ по трём пунктам:')).toBeVisible();
      await expect(screen.locator('.sk-pts li')).toHaveCount(3);
    } else {
      const criteria = screen.locator('.change');
      await expect(criteria.getByRole('heading', { name: 'Оценим по трём пунктам' })).toBeVisible();
      await expect(criteria.locator('li')).toHaveCount(3);
    }
    await expect(screen.getByRole('heading', { name: /сорвала срок релиза/u })).toBeVisible();
    await expectGates(page);
    // На 390 текущий навык помечен в списке навыков роли; на 1440 списка под вопросом нет.
    if (!wide(page)) {
      await screen.locator('details.more-n > summary').click();
      await expect(screen.locator('.exp-rows .row-sub')).toHaveText(['Идёт сейчас · 5 из 6']);
    }
    await expectDockLikeMockup(page, screen);
    await page.mouse.move(0, 0);
    await screen.getByLabel('Ваш ответ').fill('Разберу причины с командой и назову новый срок.');
    await screen.getByRole('button', { name: submit(page) }).click();
    const result = node(page, 'c04b');
    await expect(result.getByRole('heading', { name: accepted(page) })).toBeVisible();
    if (wide(page)) {
      await expect(result.locator('.sk-crit li[data-grade="confirmed"]')).toHaveCount(3);
      await result.getByRole('button', { name: 'Подтвердить «Управление сроками»' }).click();
    } else {
      await expect(
        result.getByText('В профиль попадёт: «Управление сроками — подтверждено кейсом». Верно?'),
      ).toBeVisible();
      await expect(result.locator('.tag.ok')).toHaveCount(3);
      await result.getByRole('button', { name: 'Подтвердить навык' }).click();
    }
    await expectQuestion(page, 'Kubernetes', 6);
    await expect(node(page, 'c04').getByLabel('Ваш ответ')).toHaveValue('');
    expect(calls.posts.at(-1)?.body.accepted).toBe(true);
  });

  test('B734: без «Верно» итог ждёт и после перезагрузки; «Пропустить» на C4b нет (макет)', async ({
    page,
  }) => {
    const calls = await openSkillCheck(page, PATH);
    await node(page, 'c04').getByLabel('Ваш ответ').fill('Мой ответ');
    await node(page, 'c04')
      .getByRole('button', { name: submit(page) })
      .click();
    const result = node(page, 'c04b');
    const confirm = result.getByRole('button', {
      name: wide(page) ? 'Подтвердить «Управление сроками»' : 'Верно',
    });
    await expect(confirm).toBeVisible();
    await expect(result.getByRole('button', { name: 'Пропустить' })).toHaveCount(0);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(result.getByRole('heading', { name: accepted(page) })).toBeVisible();
    await expect(confirm).toBeVisible();
    await expectGates(page);
    expect(calls.posts.some((post) => post.body.accepted !== undefined)).toBe(false);
  });

  test('C4: сбой оценки — строка на месте, ответ остался, «Повторить» тем же запросом', async ({
    page,
  }) => {
    const calls = await openSkillCheck(page, PATH, { failAnswers: 1 });
    const screen = node(page, 'c04');
    await screen.getByLabel('Ваш ответ').fill('Мой ответ');
    await screen.getByRole('button', { name: submit(page) }).click();
    await expect(screen.getByRole('alert')).toContainText('Оценка не получилась');
    await expect(screen.getByLabel('Ваш ответ')).toHaveValue('Мой ответ');
    await screen.getByRole('button', { name: 'Повторить' }).click();
    await expect(node(page, 'c04b').getByRole('heading', { name: accepted(page) })).toBeVisible();
    const answers = calls.posts.filter((post) => post.path.endsWith('/answer'));
    expect(answers).toHaveLength(2);
    expect(answers[0]?.body.requestId).toBe(answers[1]?.body.requestId);
  });

  test('C4: «Пройти ещё раз» возвращает прежний ответ в поле', async ({ page }) => {
    await openSkillCheck(page, PATH);
    const screen = node(page, 'c04');
    await screen.getByLabel('Ваш ответ').fill('Первый ответ');
    await screen.getByRole('button', { name: submit(page) }).click();
    await node(page, 'c04b').getByRole('button', { name: 'Пройти ещё раз' }).click();
    await expectQuestion(page, 'Управление сроками', 5);
    await expect(node(page, 'c04').getByLabel('Ваш ответ')).toHaveValue('Первый ответ');
  });

  test('C4: «Завершить и посмотреть итог» — навыки роли и «Проверить» (1440)', async ({ page }) => {
    test.skip(!wide(page), 'в макете 390 этих действий нет в B839');
    await openSkillCheck(page, PATH);
    await node(page, 'c04').getByLabel('Ваш ответ').fill('Мой ответ');
    await node(page, 'c04')
      .getByRole('button', { name: submit(page) })
      .click();
    const result = node(page, 'c04b');
    await result.getByText('Не согласны с оценкой?').click();
    await result.getByRole('button', { name: 'Исправить' }).click();
    await expect(result.getByRole('button', { name: 'Отправить на пересмотр' })).toBeVisible();
    await expectGates(page);
    await result.getByRole('button', { name: 'Завершить и посмотреть итог' }).click();
    await expect(page.getByRole('heading', { name: /Навыки роли · 3/u })).toBeVisible();
    await expect(page.locator('.sk-rows li')).toHaveCount(3);
    await expectGates(page);
    await page.getByRole('button', { name: 'Проверить «Управление сроками»' }).click();
    await expectQuestion(page, 'Управление сроками', 5);
    await expect(page.getByLabel('Ваш ответ')).toHaveValue('Мой ответ');
  });

  test('C4: разговор о роли, затем факты в профиль', async ({ page }) => {
    const calls = await openSkillCheck(page, PATH, {
      run: baseRun('dialogue'),
    } satisfies SkillOptions);
    const screen = node(page, 'c04');
    await expectQuestion(page, 'О вашем опыте', 1);
    await screen.getByLabel('Ваш ответ').fill('Команда из 12 человек');
    await screen.getByRole('button', { name: submit(page) }).click();
    await expect(screen.getByRole('heading', { name: 'Что добавить в профиль' })).toBeVisible();
    // B801: факты не отмечены заранее — кандидат отмечает их по одному.
    await expect(screen.getByLabel('Планировал релизы по кварталам')).not.toBeChecked();
    await screen.getByRole('checkbox').first().check();
    await screen.getByRole('button', { name: 'Добавить в профиль · 1' }).click();
    await expectQuestion(page, 'Go, PostgreSQL', 4);
    const saved = calls.posts.find((post) => post.path.endsWith('/suggestions'));
    expect(
      (saved?.body.suggestions as Array<{ accepted: boolean }>).map((item) => item.accepted),
    ).toEqual([true, false]);
  });

  test('C4 без роли: берётся первая роль поиска с готовой проверкой (B645)', async ({ page }) => {
    test.skip(!wide(page), 'B839: на 390 статусы всех ролей не читаются, см. career-390.spec.ts');
    const calls = await openSkillCheck(page, PATH, {
      ready: true,
      searchRoles: ['VP of Engineering', 'Руководитель разработки'],
      insufficient: ['VP of Engineering'],
    });
    await expectQuestion(page, 'Управление сроками', 5);
    expect(calls.posts[0]).toEqual({ path: 'start', body: { role: 'Руководитель разработки' } });
  });

  test('C4: мало требований — короткая строка и выбор роли на месте (B645)', async ({ page }) => {
    await openSkillCheck(page, `${PATH}?role=${encodeURIComponent('VP of Engineering')}`, {
      ready: true,
      searchRoles: ['VP of Engineering', 'CTO', 'Руководитель разработки'],
      insufficient: ['VP of Engineering', 'CTO'],
    });
    const screen = node(page, 'c04');
    // B726 (прод 23.11): роль, которую тоже нельзя проверить, в выбор не попадает — второй тупик.
    // B839: на 390 роли показаны без статусов — статус читается по нажатию.
    await expect(screen.getByRole('link', { name: /^Проверить «/u })).toHaveCount(
      wide(page) ? 1 : 2,
    );
    await expect(screen.locator('.re-line')).toHaveText(
      'По роли «VP of Engineering» в вакансиях мало требований для проверки.',
    );
    await expect(screen.getByRole('heading', { level: 2 })).toHaveCount(0);
    await expect(screen.getByText(/ещё собираются/u)).toHaveCount(0);
    await screen.getByRole('link', { name: 'Проверить «Руководитель разработки»' }).click();
    await expectQuestion(page, 'Управление сроками', 5);
  });

  test('B767: два варианта одной роли с одним русским названием — на выбор одна роль', async ({
    page,
  }) => {
    await openSkillCheck(page, `${PATH}?role=${encodeURIComponent('VP of Engineering')}`, {
      ready: true,
      searchRoles: ['VP of Engineering', 'Head of Technical Support', 'Customer Support Director'],
      insufficient: ['VP of Engineering'],
      titlesRu: {
        'Head of Technical Support': 'Руководитель службы поддержки',
        'Customer Support Director': 'Руководитель службы поддержки',
      },
    });
    const screen = node(page, 'c04');
    await expect(screen.getByRole('link', { name: /^Проверить «/u })).toHaveCount(1);
    await expect(
      screen.getByRole('link', { name: 'Проверить «Руководитель службы поддержки»' }),
    ).toBeVisible();
  });

  test('C4: «Пропустить · продолжу позже» ведёт к ролям', async ({ page }) => {
    await openSkillCheck(page, PATH);
    const later = wide(page) ? 'Продолжить позже' : 'Пропустить · продолжу позже';
    await node(page, 'c04').getByRole('button', { name: later }).click();
    await expect(page).toHaveURL(/\/app\/career$/u);
  });

  test('S9: «Проверить» открывает проверку роли поиска', async ({ page }) => {
    await openCareer(page, '/app/career');
    await expect(
      page.locator('.sk-strip').getByRole('link', {
        name: wide(page) ? 'Проверить навыки' : /вопросов по роли/u,
      }),
    ).toHaveAttribute('href', `${PATH}?role=${encodeURIComponent('Руководитель разработки')}`);
  });

  for (const [name, answer] of [
    ['c04-proverka-navykov', false],
    ['c04b-proverka-itog', true],
  ] as const) {
    test(`снимки: ${name}`, async ({ page }, testInfo) => {
      test.skip(!SHOTS, 'снимки снимаются по запросу: B640_SHOTS=1');
      mkdirSync('.s13-shots', { recursive: true });
      const desktop = testInfo.project.name === 'desktop-1440';
      await openSkillCheck(page, PATH);
      for (const theme of ['light', 'dark'] as const) {
        await page.evaluate((value) => window.localStorage.setItem('oq_b640_theme', value), theme);
        await page.goto(PATH, { waitUntil: 'domcontentloaded' });
        const field = node(page, 'c04').getByLabel('Ваш ответ');
        await field.fill(
          'Сначала разберу с командой, где застряли: обычно это зависимость от другой команды. Заказчику в тот же день скажу новый срок и что мы отрезаем из объёма…',
        );
        if (answer) {
          await node(page, 'c04')
            .getByRole('button', { name: submit(page) })
            .click();
          await expect(node(page, 'c04b').getByRole('heading').first()).toBeVisible();
        }
        for (const width of desktop ? [1440, 1176] : [390]) {
          await page.setViewportSize({ width, height: desktop ? 900 : 844 });
          await page.screenshot({
            path: `.s13-shots/${name}-${width}-${theme}.png`,
            fullPage: true,
          });
        }
        if (answer)
          await node(page, 'c04b').getByRole('button', { name: 'Пройти ещё раз' }).click();
      }
    });
  }
});
