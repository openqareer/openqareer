import { expect, test, type Page } from '@playwright/test';
import { expectGates } from './gates';
import { UNDELIVERED } from './todayFixture';
import { openWideToday, wideDay, WIDE_QUEUE } from './todayWideFixture';

const today = (page: Page) => page.locator('[data-b640-node="s03"]');

test.describe('B813: «Сегодня» на 1440 по макету v2', () => {
  test.skip(({ viewport }) => (viewport?.width ?? 0) < 1100, 'Только от 1100 px');

  test('после первого отклика: главное дело, список дел, вакансии; гейты', async ({ page }) => {
    await openWideToday(page);
    const screen = today(page);
    await expect(screen.locator('.td-next h2')).toHaveText(
      'Отклик в «Северный Терминал» почти готов',
    );
    await expect(screen.locator('.td-todo .td-line')).toHaveCount(2);
    await expect(screen.locator('.td-vl .vt-row')).toHaveCount(3);
    await expect(screen.getByRole('link', { name: /^Все .*ваканс/u })).toBeVisible();
    await expect(page.locator('.b640 .is-primary:visible')).toHaveCount(1);
    await expectGates(page);
    await screen.getByRole('link', { name: 'Проверить и откликнуться' }).click();
    await expect(page).toHaveURL(/\/app\/responses\/app-north\/letter/u);
  });

  test('кнопки списка ведут в «Отклики», в пост и в «Вакансии»', async ({ page }) => {
    await openWideToday(page);
    const screen = today(page);
    await expect(screen.getByRole('link', { name: 'Все отклики' })).toHaveAttribute(
      'href',
      '/app/responses',
    );
    await expect(screen.getByRole('link', { name: 'Открыть пост' })).toHaveAttribute(
      'href',
      /post=draft-1/u,
    );
    await screen.getByRole('link', { name: /^Все .*ваканс/u }).click();
    await expect(page).toHaveURL(/\/app\/vacancies$/u);
  });

  test('дел на сегодня нет: спокойная карточка', async ({ page }) => {
    await openWideToday(page, { day: wideDay([]) });
    const screen = today(page);
    await expect(screen.getByText('На сегодня дел нет')).toBeVisible();
    await expect(screen.getByRole('link', { name: 'Смотреть вакансии' })).toBeVisible();
    await expect(screen.locator('.td-next')).toHaveCount(0);
  });

  test('дел больше, чем показано: «Показать ещё»', async ({ page }) => {
    await openWideToday(page, { day: wideDay(WIDE_QUEUE, 17) });
    await expect(today(page).getByText('Показано 3 из 17 дел')).toBeVisible();
    await expect(today(page).getByRole('button', { name: 'Показать ещё 14' })).toBeVisible();
  });

  test('отклик не дошёл: карточка с действием и «Открыть отклик»', async ({ page }) => {
    await openWideToday(page, { responses: [UNDELIVERED] });
    const screen = today(page);
    await expect(screen.getByText('Отклик в «Карта Технологии» не дошёл.')).toBeVisible();
    await expect(screen.getByRole('link', { name: 'Войти в hh.ru' })).toBeVisible();
    await expect(screen.getByRole('link', { name: 'Открыть отклик' })).toBeVisible();
  });

  test('«Ищете работу?»: «Нет», затем «Отменить ответ»', async ({ page }) => {
    const calls = await openWideToday(page, { status: 'looking', signal: 'started_search' });
    const screen = today(page);
    await expect(screen.getByText('Сменим статус на «Ищу работу»')).toBeVisible();
    // Макет g07z: строка заголовка с ⓘ — 32 px.
    await expect(screen.locator('.td-calm .td-title')).toHaveCSS('height', '32px');
    await screen.getByRole('button', { name: 'Нет', exact: true }).click();
    await expect(screen.locator('.td-toast')).toContainText('Хорошо, оставляем «Присматриваюсь»');
    await screen.getByRole('button', { name: 'Отменить ответ' }).click();
    await expect.poll(() => calls.answers).toEqual(['no', 'undo']);
  });

  test('статус сменился: «Вернуть прежний» возвращает и даёт отменить', async ({ page }) => {
    const calls = await openWideToday(page, { revert: true, status: 'looking' });
    const screen = today(page);
    await screen.getByRole('button', { name: 'Вернуть прежний' }).click();
    await expect(screen.locator('.td-toast')).toContainText('Статус возвращён');
    expect(calls.reverted).toBe(1);
  });

  test('вопросы по статусу (w1–w3) и «Пропустить»', async ({ page }) => {
    await openWideToday(page, { searchRoles: [] });
    const screen = today(page);
    await expect(screen.getByRole('heading', { name: 'Какую роль ищете?' })).toBeVisible();
    await expect(screen.getByRole('button', { name: /^Показать .*ваканс/u })).toBeDisabled();
    await expect(screen.getByRole('link', { name: 'Помочь выбрать' })).toHaveAttribute(
      'href',
      '/app/career/roles',
    );
    // Макет w1 задаёт 40 px от поля до кнопок, гейт spacing допускает 32: он здесь не гоняется.
    await expectGates(page, {
      only: [
        'primary_pinned',
        'first_screen',
        'modal_fit',
        'row_actions',
        'field_height',
        'desktop_bottom',
      ],
    });
    await screen.getByRole('button', { name: 'Пропустить' }).click();
    await expect(screen.locator('.td-next h2')).toContainText('почти готов');
  });

  test('«не знаю, кем» и смена профессии спрашивают своё', async ({ page }) => {
    await openWideToday(page, { status: 'choosing_role', searchRoles: [] });
    await expect(
      today(page).getByRole('heading', { name: 'Посмотрите, кем вы можете работать' }),
    ).toBeVisible();
    await expect(today(page).getByRole('link', { name: 'Показать роли' })).toHaveAttribute(
      'href',
      '/app/career/roles',
    );
  });

  test('смена профессии без новой роли: «Куда хотите перейти?»', async ({ page }) => {
    await openWideToday(page, { status: 'changing_profession' });
    await expect(today(page).getByRole('heading', { name: 'Куда хотите перейти?' })).toBeVisible();
    await expect(today(page).getByRole('button', { name: 'Выбрать новую роль' })).toBeDisabled();
  });

  test('«Работаю» без цели: «Поставить цель» открывает форму с названием', async ({ page }) => {
    await openWideToday(page, { status: 'working' });
    const screen = today(page);
    await screen.getByLabel('Цель').fill('Операционный директор');
    await screen.getByRole('button', { name: 'Поставить цель' }).click();
    await expect(page).toHaveURL(/\/app\/diary\/goals\/new\?title=/u);
  });

  test('«Сегодня» не загрузилось: «Повторить»', async ({ page }) => {
    await openWideToday(page, { statusFailures: 1 });
    const screen = today(page);
    await expect(screen.getByRole('alert')).toContainText('«Сегодня» не загрузилось.');
    await screen.getByRole('button', { name: 'Повторить' }).click();
    await expect(screen.locator('.td-next')).toBeVisible();
  });

  const interview = {
    ...UNDELIVERED,
    deliveryReceipt: null,
    stage: 'interview',
    interviewScheduledAt: [new Date(Date.now() - 86_400_000).toISOString()],
  };

  test('после интервью: карточка разбора остаётся на экране', async ({ page }) => {
    await openWideToday(page, { responses: [interview] });
    const title = today(page).getByText('Как прошло интервью с «Карта Технологии»?');
    await expect(title).toBeVisible();
    await expect(today(page).locator('.td-vl .vt-row')).toHaveCount(3);
    await page.waitForTimeout(3000);
    await expect(title).toBeVisible();
    await expect(today(page).getByRole('link', { name: 'Загрузить запись' })).toHaveAttribute(
      'href',
      /r-karta/u,
    );
  });

  test('пришёл оффер: «Открыть оффер» ведёт к офферам', async ({ page }) => {
    await openWideToday(page, {
      responses: [{ ...interview, stage: 'offer', interviewScheduledAt: [] }],
    });
    await expect(today(page).getByRole('link', { name: 'Открыть оффер' })).toHaveAttribute(
      'href',
      /offers/u,
    );
  });

  test('ответ на сигнал не сохранился: «Повторить» отправляет тот же ответ', async ({ page }) => {
    let failed = false;
    const calls = await openWideToday(page, {
      status: 'looking',
      signal: 'started_search',
      routes: (target) =>
        target.route('**/api/v1/candidate/status/signal**', (route) => {
          if (failed || route.request().method() === 'GET') return route.fallback();
          failed = true;
          return route.fulfill({ status: 500, json: {} });
        }),
    });
    await today(page).getByRole('button', { name: 'Нет', exact: true }).click();
    await today(page).getByRole('button', { name: 'Повторить' }).click();
    await expect.poll(() => calls.answers).toEqual(['no']);
  });

  test('«Работаю»: план не прочитался — ошибка и «Повторить»', async ({ page }) => {
    await openWideToday(page, {
      status: 'working',
      routes: (target) =>
        target.route('**/api/v1/candidate/career-diary', (route) =>
          route.fulfill({ status: 500, json: {} }),
        ),
    });
    await expect(today(page).getByRole('alert')).toContainText('«Сегодня» не загрузилось.');
    await expect(today(page).getByRole('button', { name: 'Повторить' })).toBeVisible();
  });

  test('g32: под открытой подсказкой кнопка главного дела контурная', async ({ page }) => {
    await openWideToday(page, {
      routes: (target) =>
        target.route('**/api/v1/candidate/section-hints', (route) =>
          route.fulfill({
            json: { data: { shown: [], hasResponses: true, interviewScheduled: false } },
          }),
        ),
    });
    const hint = page.locator('[data-rw-hint]');
    const lead = today(page).getByRole('link', { name: 'Проверить и откликнуться' });
    await expect(hint).toBeVisible();
    await expect(lead).not.toHaveClass(/is-primary/u);
    await expect(lead).toHaveClass(/is-lg/u);
    await expect(page.locator('.b640 .is-primary:visible')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(hint).toHaveCount(0);
    await expect(lead).toHaveClass(/is-primary/u);
  });
});
