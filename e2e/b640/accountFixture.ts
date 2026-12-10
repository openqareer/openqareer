import { expect, type Page, type Route } from '@playwright/test';
import { mockSignedInCabinet } from '../fixtures/mockSignedInCabinet';

/** Моки «Аккаунта»: общие для специй и сверки с макетами. */
const HH = {
  platform: 'hh',
  available: true,
  capabilities: ['resume_read'],
  importsCareerHistory: true,
  status: 'connected',
  accessMode: 'native_session_snapshot',
  connectedAt: '2026-11-10T09:00:00.000Z',
  lastImportedAt: '2026-11-03T06:12:00.000Z',
  factCount: 12,
} as const;
const LINKEDIN = {
  platform: 'linkedin',
  available: true,
  capabilities: ['profile_read'],
  importsCareerHistory: true,
  status: 'disconnected',
} as const;

const EVENTS = [
  'ev-reply',
  'ev-reminder',
  'ev-approval',
  'ev-delivery-error',
  'ev-target-company',
  'ev-weekly-digest',
].map((key) => ({ key, app: key !== 'ev-weekly-digest', email: true, telegram: false }));

export interface AccountMocks {
  readonly telegram?: 'off' | 'on';
  readonly plan?: 'free' | 'pro';
  /** Сверка с макетом: дополнительные моды до открытия страницы (последний route важнее). */
  readonly before?: (page: Page) => Promise<void>;
}

export interface Calls {
  preferenceWrites: number;
  invitationWrites: number;
  deliveryWrites: object[];
  linkRequests: number;
  disconnected: string[];
  passwordChanges: number;
}

export async function openAccount(
  page: Page,
  path: string,
  mocks: AccountMocks = {},
): Promise<Calls> {
  const calls: Calls = {
    preferenceWrites: 0,
    invitationWrites: 0,
    deliveryWrites: [],
    linkRequests: 0,
    disconnected: [],
    passwordChanges: 0,
  };
  const state = { telegram: mocks.telegram === 'on', linkIssued: false, hh: true };
  const preferences = EVENTS.map((item) => ({ ...item }));
  const notifications = async (route: Route, pathname: string): Promise<boolean> => {
    const method = route.request().method();
    if (pathname.endsWith('/notifications/preferences') && method === 'GET') {
      await route.fulfill({ json: { data: { events: preferences } } });
      return true;
    }
    const key = pathname.match(/\/notifications\/preferences\/([^/]+)$/u)?.[1];
    if (key && method === 'PUT') {
      calls.preferenceWrites += 1;
      const saved = { key, ...(route.request().postDataJSON() as object) };
      await route.fulfill({ json: { data: saved } });
      return true;
    }
    if (pathname.endsWith('/notifications/channels')) {
      // После выдачи ссылки бот «подтверждает» при следующем чтении канала.
      if (state.linkIssued) state.telegram = true;
      const telegram = {
        available: true,
        connected: state.telegram,
        linkedAt: null,
        botUsername: 'openqareer_bot',
      };
      await route.fulfill({ json: { data: { emailAvailable: true, telegram, mandatory: {} } } });
      return true;
    }
    if (pathname.endsWith('/telegram/state')) {
      // B690: бот «подтверждает» при следующем чтении состояния, имя приходит с ним.
      if (state.linkIssued) state.telegram = true;
      const data = state.telegram
        ? { state: 'connected', expiresAt: null, username: '@msokolova_dev' }
        : { state: 'none', expiresAt: null, username: null };
      await route.fulfill({ json: { data } });
      return true;
    }
    if (pathname.endsWith('/telegram/link')) {
      calls.linkRequests += 1;
      state.linkIssued = true;
      const expiresAt = new Date(Date.now() + 600_000).toISOString();
      await route.fulfill({
        json: { data: { startUrl: 'https://t.me/openqareer_bot?start=mock-code', expiresAt } },
      });
      return true;
    }
    if (pathname.endsWith('/telegram/connection')) {
      state.telegram = false;
      state.linkIssued = false;
      await route.fulfill({ json: { data: { connected: false, disconnected: true } } });
      return true;
    }
    return false;
  };
  await mockSignedInCabinet(page, {
    cabinetB640: true,
    accountNotificationHandler: notifications,
    billing: { initialPlan: mocks.plan ?? 'pro' },
  });
  await page.route('**/api/v1/candidate/b640/notifications/preferences/invitations', (route) => {
    const method = route.request().method();
    if (method === 'PUT') calls.invitationWrites += 1;
    const body = method === 'PUT' ? (route.request().postDataJSON() as object) : {};
    const saved = { key: 'ev-invitation', app: true, email: true, telegram: true, ...body };
    return route.fulfill({ json: { data: saved } });
  });
  let delivery = { frequency: 'immediate', hideCompany: false };
  await page.route('**/api/v1/candidate/b640/notifications/preferences/delivery', (route) => {
    if (route.request().method() === 'PUT') {
      delivery = route.request().postDataJSON() as typeof delivery;
      calls.deliveryWrites.push(delivery);
    }
    return route.fulfill({ json: { data: delivery } });
  });
  await page.route('**/api/v1/candidate/connections**', (route) => {
    const platform = new URL(route.request().url()).pathname.split('/connections/')[1];
    if (route.request().method() === 'DELETE' && platform) {
      calls.disconnected.push(platform);
      state.hh = false;
      return route.fulfill({ json: { data: { platform, connectionRemoved: true } } });
    }
    const hh = state.hh ? HH : { ...LINKEDIN, platform: 'hh' };
    return route.fulfill({ json: { data: [hh, LINKEDIN] } });
  });
  await page.route('**/api/v1/account/password', (route) => {
    calls.passwordChanges += 1;
    return route.fulfill({
      json: {
        data: { username: 'flagged.test', email: null, displayName: null, role: 'candidate' },
      },
    });
  });
  await mocks.before?.(page);
  await page.goto(path, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.b640 .page.set-page')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.b640 .page.set-page')).not.toHaveAttribute('aria-busy', 'true');
  return calls;
}
