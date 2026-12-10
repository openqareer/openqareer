// Сверка «Дневника» (B795): записи, итог недели, цели, план 30-60-90 на фикстурах e2e раздела.
import type { Page } from '@playwright/test';
import { mockSignedInCabinet } from '../../fixtures/mockSignedInCabinet';
import { mockAdaptation } from '../adaptationFixture';
import { CURRENT_WEEK, mockDiary } from '../diaryFixture';
import type { ParityState } from './states';

const SETTLE_MS = 1000;

async function openNode(page: Page, path: string, node: string, plan = false): Promise<void> {
  await mockSignedInCabinet(page, { cabinetB640: true });
  if (plan) await mockAdaptation(page);
  else await mockDiary(page);
  await page.goto(path, { waitUntil: 'domcontentloaded' });
  await page
    .locator(`.b640 [data-b640-node="${node}"]`)
    .first()
    .waitFor({ state: 'visible', timeout: 20_000 });
  await page.waitForTimeout(SETTLE_MS);
}

export const DIARY_PARITY_STATES: readonly ParityState[] = [
  {
    id: 'diary#zapisi',
    root: 'main',
    open: (p) => openNode(p, '/app/diary', 'd00'),
  },
  {
    id: 'diary#itog-nedeli',
    root: 'main',
    open: (p) => openNode(p, `/app/diary/week?week=${CURRENT_WEEK}`, 'd00d'),
  },
  {
    id: 'diary-goals#celi',
    root: 'main',
    open: (p) => openNode(p, '/app/diary/goals', 'd02'),
  },
  {
    id: 'diary-plan#plan',
    root: 'main',
    open: (p) => openNode(p, '/app/diary/adaptation', 'd01', true),
  },
];
