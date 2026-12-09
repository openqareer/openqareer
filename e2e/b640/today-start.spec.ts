import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { mockSignedInCabinet } from '../fixtures/mockSignedInCabinet';
import { expectGates } from './gates';

const API = '**/api/v1/candidate';

function statusToday(chosen: boolean) {
  return {
    status: 'job_search',
    title: 'Ищу работу',
    chosen,
    since: null,
    modules: [{ key: 'next_action', title: 'Следующее действие' }],
    revert: null,
  };
}

async function openToday(page: Page, chosen: boolean): Promise<{ puts: string[] }> {
  const puts: string[] = [];
  await mockSignedInCabinet(page, { cabinetB640: true });
  await page.route(`${API}/status/today`, (route) =>
    route.fulfill({ json: { data: { today: statusToday(chosen) } } }),
  );
  await page.route(`${API}/status`, (route) => {
    if (route.request().method() === 'PUT') {
      puts.push(String(route.request().postData()));
      const state = {
        current: {
          status: 'choosing_role',
          label: 'Ищу, кем работать',
          title: 'Ищу, кем работать',
          targetProfession: null,
          since: null,
          chosen: true,
        },
        statuses: [],
        history: [],
        revert: null,
      };
      return route.fulfill({ json: { data: state } });
    }
    return route.fallback();
  });
  await page.goto('/app/today', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('cabinet-b640')).toBeVisible({ timeout: 15_000 });
  return { puts };
}

/** Новый пользователь: в профиле пусто, файл загружается без вопроса. */
async function emptyProfile(page: Page) {
  await page.route(`${API}/resume`, (route) => route.fulfill({ json: { data: { draft: null } } }));
}

test.describe('B823: стартовый экран «Сегодня»', () => {
  test('o01: статус не выбирали — «Что вы сейчас ищете?», цель по умолчанию «не знаю, кем»', async ({
    page,
  }) => {
    await openToday(page, false);
    await expect(page.getByRole('heading', { name: 'Что вы сейчас ищете?' })).toBeVisible();
    await expect(page.getByRole('radio', { name: 'Работу, но пока не знаю, кем' })).toBeChecked();
    await expect(page.getByRole('heading', { name: 'Можно уже сейчас' })).toBeVisible();
    await expectGates(page);
  });

  test('«Выбрать цель» сохраняет статус и ведёт к «Расскажите о своём опыте»', async ({ page }) => {
    const calls = await openToday(page, false);
    await page.getByRole('button', { name: 'Выбрать цель' }).click();
    await expect(page.getByRole('heading', { name: 'Расскажите о своём опыте' })).toBeVisible();
    expect(calls.puts.join('')).toContain('choosing_role');
    await expect(page.getByRole('button', { name: 'Загрузить резюме' })).toBeVisible();
    await expectGates(page);
  });

  test('«Пропустить» на опыте открывает обычное «Сегодня» и больше не возвращается', async ({
    page,
  }) => {
    await openToday(page, false);
    await page.getByRole('button', { name: 'Пропустить' }).click();
    await page.getByRole('button', { name: 'Пропустить' }).click();
    await expect(page.getByRole('heading', { name: 'Расскажите о своём опыте' })).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Что вы сейчас ищете?' })).toHaveCount(0);
  });

  test('статус выбран — стартового экрана нет', async ({ page }) => {
    await openToday(page, true);
    await expect(page.locator('[data-b640-node="s03"] h2').first()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Что вы сейчас ищете?' })).toHaveCount(0);
  });

  test('o03: пока резюме дочитывается, спрашиваем город и сохраняем ответ', async ({ page }) => {
    await openToday(page, false);
    await emptyProfile(page);
    const profiles: string[] = [];
    await page.route(`${API}/resume/import`, (route) =>
      route.fulfill({
        json: {
          data: {
            refinement: 'pending',
            factCount: 3,
            structuredBy: 'rules',
            resume: { draft: { experience: [{}, {}, {}], skills: [], candidate: {} } },
          },
        },
      }),
    );
    await page.route(`${API}/resume/import/refinement`, (route) =>
      route.fulfill({ json: { data: { status: 'pending' } } }),
    );
    await page.route(`${API}/decision-profile`, (route) => {
      if (route.request().method() !== 'PUT') return route.fulfill({ json: { data: null } });
      profiles.push(String(route.request().postData()));
      return route.fulfill({ json: { data: route.request().postDataJSON() } });
    });
    await page.getByRole('button', { name: 'Пропустить' }).click();
    await page.locator('input[type="file"]').setInputFiles({
      name: 'resume.pdf',
      mimeType: 'application/pdf',
      buffer: readFileSync('src/features/workspace/fixtures/linkedin-owner-profile.pdf'),
    });
    await expect(page.getByRole('heading', { name: 'Где вы ищете работу?' })).toBeVisible();
    await expect(page.getByText('Нашли 3')).toBeVisible();
    const moscow = page.getByRole('button', { name: 'Москва' });
    await moscow.click();
    await expect(moscow).toHaveAttribute('aria-pressed', 'true');
    expect(profiles.join('')).toContain('Москва');
    await expectGates(page);
  });

  test('разбор не удался: «Повторить» возвращает к загрузке резюме', async ({ page }) => {
    await openToday(page, false);
    await emptyProfile(page);
    await page.route(`${API}/resume/import`, (route) =>
      route.fulfill({
        status: 422,
        json: { error: { code: 'resume_unreadable', message: 'В файле не нашли опыта работы.' } },
      }),
    );
    await page.getByRole('button', { name: 'Пропустить' }).click();
    await page.locator('input[type="file"]').setInputFiles({
      name: 'resume.pdf',
      mimeType: 'application/pdf',
      buffer: readFileSync('src/features/workspace/fixtures/linkedin-owner-profile.pdf'),
    });
    await page.getByRole('button', { name: 'Повторить' }).click();
    await expect(page.getByRole('button', { name: 'Загрузить резюме' })).toBeVisible();
  });

  test('в профиле уже есть опыт: файл не загружается без согласия', async ({ page }) => {
    await openToday(page, false);
    let imports = 0;
    await page.route(`${API}/resume/import`, (route) => {
      imports += 1;
      return route.fulfill({ status: 422, json: { error: { code: 'x', message: 'x' } } });
    });
    await page.getByRole('button', { name: 'Пропустить' }).click();
    await page.locator('input[type="file"]').setInputFiles({
      name: 'resume.pdf',
      mimeType: 'application/pdf',
      buffer: readFileSync('src/features/workspace/fixtures/linkedin-owner-profile.pdf'),
    });
    const dialog = page.getByRole('dialog', { name: 'Заменить профиль данными из файла?' });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Отмена' }).click();
    await expect(dialog).toHaveCount(0);
    expect(imports).toBe(0);
  });
});
