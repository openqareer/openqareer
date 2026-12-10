// Один шрифт на обеих сторонах сверки: эталон снимается на Mac, сборка меряется на Linux-раннере,
// а метрики системных шрифтов у них разные (переносы строк, `ch`). Onest (OFL-1.1) уже в зависимостях.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const WEIGHTS = [400, 600, 700];
const SUBSETS = ['cyrillic', 'latin'];
let cached;

function filesDir() {
  const require = createRequire(import.meta.url);
  return join(dirname(require.resolve('@fontsource/onest/package.json')), 'files');
}

/** CSS: `ParityFont` из Onest (кириллица и латиница, 400/600/700) и подмена шрифта на всей странице. */
export function parityFontCss() {
  if (cached) return cached;
  const dir = filesDir();
  const faces = SUBSETS.flatMap((subset) =>
    WEIGHTS.map((weight) => {
      const data = readFileSync(join(dir, `onest-${subset}-${weight}-normal.woff2`)).toString(
        'base64',
      );
      const range =
        subset === 'cyrillic'
          ? 'U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116'
          : 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';
      return `@font-face{font-family:"ParityFont";font-weight:${weight};src:url(data:font/woff2;base64,${data}) format("woff2");unicode-range:${range}}`;
    }),
  );
  cached = `${faces.join('')}*{font-family:"ParityFont" !important}`;
  return cached;
}

/** Ставит шрифт и ждёт загрузки начертаний, пока страница не перестроится. */
export async function applyParityFont(page) {
  await page.addStyleTag({ content: parityFontCss() });
  await page.evaluate(async () => {
    await Promise.all(
      [400, 600, 700].map((w) => document.fonts.load(`${w} 16px "ParityFont"`, 'Аa')),
    );
    await document.fonts.ready;
  });
  await page.waitForTimeout(150);
}
