import { expect, test, type Locator, type Page } from '@playwright/test';
import { mockSignedInCabinet } from '../fixtures/mockSignedInCabinet';
import { mockDiary } from './diaryFixture';
import { mockResponses } from './responsesFixture';
import { openSkillCheck } from './skillCheckFixture';

/** B846: граница поля не слабее 3:1 к фону вокруг (WCAG 1.4.11), светлая и тёмная темы. */
const MIN_RATIO = 3;
const READY = { timeout: 15_000 };

/**
 * Контраст границы к фону вокруг: рамка или внутренняя тень самого поля,
 * у поля без своей границы — ближайшей обёртки (не дальше двух уровней).
 */
function boundaryContrast(field: Locator): Promise<number> {
  return field.evaluate((element) => {
    const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
    const rgba = (color: string): number[] => {
      canvas.clearRect(0, 0, 1, 1);
      canvas.fillStyle = color;
      canvas.fillRect(0, 0, 1, 1);
      const data = canvas.getImageData(0, 0, 1, 1).data;
      return [data[0]!, data[1]!, data[2]!, data[3]! / 255];
    };
    const over = (top: number[], bottom: number[]): number[] =>
      [0, 1, 2].map((i) => top[i]! * top[3]! + bottom[i]! * (1 - top[3]!)).concat(1);
    const luminance = (color: number[]): number => {
      const channel = (value: number) => {
        const v = value / 255;
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      };
      return (
        0.2126 * channel(color[0]!) + 0.7152 * channel(color[1]!) + 0.0722 * channel(color[2]!)
      );
    };
    const backgroundOf = (from: Element | null): number[] => {
      const layers: number[][] = [];
      for (let node = from; node; node = node.parentElement) {
        const color = rgba(getComputedStyle(node).backgroundColor);
        if (color[3]! > 0) layers.push(color);
        if (color[3]! >= 0.99) break;
      }
      return layers.reverse().reduce((below, layer) => over(layer, below), [255, 255, 255, 1]);
    };
    const edgeColor = (node: Element): string | null => {
      const style = getComputedStyle(node);
      if (parseFloat(style.borderTopWidth) > 0 && parseFloat(style.borderBottomWidth) > 0) {
        return style.borderTopColor;
      }
      if (!style.boxShadow.includes('inset')) return null;
      return /^[a-z]+\([^)]*\)/u.exec(style.boxShadow)?.[0] ?? null;
    };
    let host: Element | null = element;
    for (let level = 0; host && level <= 2; level += 1, host = host.parentElement) {
      const color = edgeColor(host);
      if (!color) continue;
      const around = backgroundOf(host.parentElement);
      const [light, dark] = [luminance(over(rgba(color), around)), luminance(around)].sort(
        (a, b) => b - a,
      );
      return Math.round(((light! + 0.05) / (dark! + 0.05)) * 100) / 100;
    }
    return 1;
  });
}

const isNarrow = (page: Page) => (page.viewportSize()?.width ?? 0) < 768;

const FIELDS: Record<string, (page: Page) => Promise<Locator>> = {
  'Проверка навыков: ответ': async (page) => {
    await openSkillCheck(page, '/app/career/skills');
    return page.getByLabel('Ваш ответ');
  },
  'Дневник: «Что произошло?»': async (page) => {
    await mockSignedInCabinet(page, { cabinetB640: true });
    await mockDiary(page);
    await page.goto('/app/diary', { waitUntil: 'domcontentloaded' });
    return page.getByPlaceholder('Что произошло?');
  },
  'ИИ-консультант: вопрос': async (page) => {
    await mockSignedInCabinet(page, { cabinetB640: true });
    await page.route('**/api/v1/candidate/me/messages**', (route) =>
      route.fulfill({ json: { data: [], meta: { nextOffset: null } } }),
    );
    await page.goto('/app/consultant', { waitUntil: 'domcontentloaded' });
    return page.locator('.b640 aside.panel-col form.compose textarea');
  },
  'Профиль: новый навык': async (page) => {
    await mockSignedInCabinet(page, { cabinetB640: true });
    await page.goto('/app/profile', { waitUntil: 'domcontentloaded' });
    if (!isNarrow(page)) return page.getByPlaceholder('Например, Primavera');
    await page.locator('.pf-m-chip.is-more').click();
    await page.locator('.skill-add summary').click();
    return page.locator('#sk-add');
  },
  'Отклики: тумблер автооткликов': async (page) => {
    await mockResponses(page, { automation: false });
    await page.goto('/app/responses', { waitUntil: 'domcontentloaded' });
    return page.getByRole('switch', { name: 'Автоотклики' });
  },
};

for (const theme of ['light', 'dark'] as const) {
  test.describe(`B846: граница поля ≥3:1, тема ${theme}`, () => {
    for (const [name, open] of Object.entries(FIELDS)) {
      test(name, async ({ page }, info) => {
        await page.addInitScript((value) => localStorage.setItem('oq_b640_theme', value), theme);
        await page.emulateMedia({ colorScheme: theme });
        const field = await open(page);
        await expect(field).toBeVisible(READY);
        await expect(page.locator('.b640[data-theme]').first()).toHaveAttribute(
          'data-theme',
          theme,
        );
        // Покой, а не фокус: фокус красит границу акцентом.
        await page.mouse.move(0, 0);
        await field.evaluate((element) => (element as HTMLElement).blur());
        const ratio = await boundaryContrast(field);
        if (process.env.B640_SHOTS) {
          const file = `field-${Object.keys(FIELDS).indexOf(name)}-${theme}-${info.project.name}.png`;
          await field.scrollIntoViewIfNeeded();
          await page.screenshot({ path: `${process.env.B640_SHOTS}/${file}` });
        }
        if (process.env.FIELD_CONTRAST_REPORT) {
          console.log(`CONTRAST|${name}|${theme}|${info.project.name}|${ratio}`);
        }
        expect(ratio).toBeGreaterThanOrEqual(MIN_RATIO);
      });
    }
  });
}

/** Кружок выключенного тумблера: к дорожке и к фону страницы вокруг неё. */
function knobContrast(toggle: Locator): Promise<{ track: number; page: number }> {
  return toggle.evaluate((element) => {
    const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
    const rgb = (color: string): number[] => {
      canvas.clearRect(0, 0, 1, 1);
      canvas.fillStyle = color;
      canvas.fillRect(0, 0, 1, 1);
      return [...canvas.getImageData(0, 0, 1, 1).data];
    };
    const luminance = (color: number[]): number => {
      const channel = (value: number) => {
        const v = value / 255;
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      };
      return (
        0.2126 * channel(color[0]!) + 0.7152 * channel(color[1]!) + 0.0722 * channel(color[2]!)
      );
    };
    const ratio = (a: number[], b: number[]): number => {
      const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
      return Math.round(((light! + 0.05) / (dark! + 0.05)) * 100) / 100;
    };
    let around: Element | null = element.parentElement;
    while (around && rgb(getComputedStyle(around).backgroundColor)[3] === 0) {
      around = around.parentElement;
    }
    const knob = rgb(getComputedStyle(element, '::after').backgroundColor);
    return {
      track: ratio(knob, rgb(getComputedStyle(element).backgroundColor)),
      page: ratio(knob, rgb(around ? getComputedStyle(around).backgroundColor : '#fff')),
    };
  });
}

for (const theme of ['light', 'dark'] as const) {
  test(`B846: кружок выключенного тумблера ≥3:1, тема ${theme}`, async ({ page }, info) => {
    await page.addInitScript((value) => localStorage.setItem('oq_b640_theme', value), theme);
    await page.emulateMedia({ colorScheme: theme });
    await mockResponses(page, { automation: false });
    await page.goto('/app/responses', { waitUntil: 'domcontentloaded' });
    const toggle = page.getByRole('switch', { name: 'Автоотклики' });
    await expect(toggle).toBeVisible(READY);
    await expect(toggle).not.toBeChecked();
    const ratio = await knobContrast(toggle);
    if (process.env.FIELD_CONTRAST_REPORT) {
      console.log(`KNOB|${theme}|${info.project.name}|${ratio.track}|${ratio.page}`);
    }
    if (process.env.B640_SHOTS) {
      await page.screenshot({
        path: `${process.env.B640_SHOTS}/knob-${theme}-${info.project.name}.png`,
      });
    }
    expect(Math.min(ratio.track, ratio.page)).toBeGreaterThanOrEqual(MIN_RATIO);
  });
}
