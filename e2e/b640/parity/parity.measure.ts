// Сверка с макетами (не блокирует PR): замер состояний сборки тем же кодом, что снял эталоны.
// Запуск: npx playwright test -c playwright.parity.config.ts; сравнение: node scripts/parity/compare.mjs.
// Файл не .spec: основной набор e2e его не подхватывает.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from '@playwright/test';
import { MEASURE_SOURCE } from './measureSource';
import { PARITY_STATES } from './states';

const OUT = join(process.cwd(), 'parity-out');

function fileName(id: string, width: number): string {
  return join(OUT, `${id.replace('#', '__')}@${width}.json`);
}

for (const state of PARITY_STATES) {
  test(`сверка: ${state.id}`, async ({ page }, testInfo) => {
    const width = testInfo.project.use.viewport?.width ?? 0;
    mkdirSync(OUT, { recursive: true });
    try {
      await state.open(page);
      const items: unknown = await page.evaluate(
        `${MEASURE_SOURCE}(${JSON.stringify(state.root)})`,
      );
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
