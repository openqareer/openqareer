// Сверка с макетами (не блокирует PR): замер состояний сборки тем же кодом, что снял эталоны.
// Запуск: npx playwright test -c playwright.parity.config.ts; сравнение: node scripts/parity/compare.mjs.
// Файл не .spec: основной набор e2e его не подхватывает.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, type Page } from '@playwright/test';
import { applyParityFont } from './parityFont.mjs';
import { MEASURE_SOURCE } from './measureSource';
import { PARITY_STATES } from './states';

const OUT = join(process.cwd(), 'parity-out');

/**
 * Заголовок экрана в сборке стоит в шапке (Topbar), в макете v2 на 390 он внутри main.
 * На 390 крупная копия `.m-large` (в макете это h1 внутри страницы), иначе заголовок шапки.
 * Решение оркестратора 09.12: разметку не меняем, шапка считается заголовком экрана,
 * положение — относительно main, как у макета.
 */
const TOPBAR_TITLE = `(() => {
  const h = document.querySelector('.m-large') || document.querySelector('header.topbar h1');
  const m = document.querySelector('main');
  if (!h || !m) return null;
  const r = h.getBoundingClientRect();
  const o = m.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return null;
  const c = getComputedStyle(h);
  const t = (h.innerText || '').replace(/\\s+/g, ' ').trim().toLowerCase().replace(/ё/g, 'е').slice(0, 48);
  return { r: 'h1', t, x: Math.round(r.x - o.x), y: Math.round(r.y - o.y), w: Math.round(r.width), h: Math.round(r.height),
    fs: c.fontSize, fw: c.fontWeight, lh: c.lineHeight, p: c.padding, br: c.borderRadius, bg: c.backgroundColor,
    bd: c.borderTopWidth + ' ' + c.borderTopColor };
})()`;

async function withTitle(page: Page, items: unknown): Promise<unknown> {
  if (!Array.isArray(items) || items.some((item: { r?: string }) => item.r === 'h1')) return items;
  const title: unknown = await page.evaluate(TOPBAR_TITLE);
  return title ? [title, ...items] : items;
}

function fileName(id: string, width: number): string {
  return join(OUT, `${id.replace('#', '__')}@${width}.json`);
}

for (const state of PARITY_STATES) {
  test(`сверка: ${state.id}`, async ({ page }, testInfo) => {
    const width = testInfo.project.use.viewport?.width ?? 0;
    mkdirSync(OUT, { recursive: true });
    try {
      await state.open(page);
      await applyParityFont(page);
      // Единицы `ch` считаются по метрикам шрифта на момент расчёта стиля: после загрузки Onest
      // стиль подмены включаем заново, иначе ширина в `ch` останется от прежнего шрифта.
      await page.evaluate(() => {
        const styles = [...document.querySelectorAll('style')];
        const last = styles[styles.length - 1];
        if (!last) return;
        last.disabled = true;
        void document.body.offsetHeight;
        last.disabled = false;
        void document.body.offsetHeight;
      });
      const measured: unknown = await page.evaluate(
        `${MEASURE_SOURCE}(${JSON.stringify(state.root)})`,
      );
      const items = state.root === 'main' ? await withTitle(page, measured) : measured;
      writeFileSync(fileName(state.id, width), JSON.stringify({ id: state.id, width, items }));
    } catch (error) {
      const message = error instanceof Error ? error.message.split('\n')[0] : String(error);
      writeFileSync(
        fileName(state.id, width),
        JSON.stringify({ id: state.id, width, error: message }),
      );
    }
  });
}
