import { withRequestTimeout } from '../requestTimeout';
import { publicFetch } from '../../connectors/publicFetch';
import { readBoundedText } from '../../connectors/readBoundedJson';
import { RobotsPolicyLoader } from '../robotsPolicyLoader';

/**
 * HTTP-клиент лент, перенесённых из freehire (B641).
 *
 * Перенос поведения `internal/ingest/sources/http.go`, `hostbackoff.go` и
 * `proxyretry.go` проекта github.com/strelov1/freehire (MIT, © 2026 freehire
 * contributors). Взято три правила:
 *
 * - повтор только того, что может пройти со второго раза: таймаут, обрыв,
 *   5xx; на 4xx площадка уже ответила, и повтор её только злит;
 * - `429`/`503` с `Retry-After` останавливает весь хост, а не один запрос:
 *   следующие страницы той же ленты ждут, сколько просили (hostbackoff);
 * - между страницами одной ленты пауза: хост не видит очередь запросов.
 */
export type FeedFetch = typeof fetch;

export interface FeedClientOptions {
  readonly fetchImpl?: FeedFetch;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly now?: () => number;
  readonly timeoutMs?: number;
  readonly retries?: number;
  readonly robots?: RobotsPolicyLoader | null;
}

export interface FeedClient {
  getJson(url: string, init?: FeedRequestInit): Promise<unknown>;
  getText(url: string, init?: FeedRequestInit): Promise<string>;
  getTextResolved(
    url: string,
    init?: FeedRequestInit,
  ): Promise<{ readonly text: string; readonly url: string }>;
  /** Тело как байты: сжатый sitemap (`.xml.gz`). */
  getBytes(url: string): Promise<Uint8Array>;
  /** Пауза между страницами одной ленты. */
  pause(ms: number): Promise<void>;
}

export interface FeedRequestInit {
  readonly method?: 'GET' | 'POST';
  readonly body?: unknown;
  /** Raw POST body for form-encoded provider APIs. */
  readonly bodyText?: string;
  /** Keep response cookies in this client and follow same-host redirects manually. */
  readonly session?: boolean;
  readonly headers?: Readonly<Record<string, string>>;
}

const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_RETRIES = 2;
const RETRY_BASE_MS = 1_500;
/** Дольше ждать хост не имеет смысла: опрос лучше упадёт и придёт по расписанию. */
const MAX_HOST_BACKOFF_MS = 120_000;
const MAX_ROBOTS_BYTES = 256_000;
const ROBOTS_TIMEOUT_MS = 8_000;
const MAX_HOST_IN_FLIGHT = 4;

export const FEED_USER_AGENT = 'Mozilla/5.0 (compatible; openqareer/1.0; +https://openqareer.com)';

/** Хосты, попросившие паузу: общие для всех лент процесса. */
const hostPausedUntil = new Map<string, number>();
interface HostRequestState {
  active: number;
  nextStartAt: number;
  waiters: Array<() => void>;
}
const hostRequests = new Map<string, HostRequestState>();

const FEED_ROBOTS = new RobotsPolicyLoader({
  fetchRobots: async (url) => {
    try {
      const response = await publicFetch(url, {
        headers: { 'User-Agent': FEED_USER_AGENT },
        signal: AbortSignal.timeout(ROBOTS_TIMEOUT_MS),
        redirect: 'manual',
      });
      if (response.status >= 300 && response.status < 400) return { status: 0, body: null };
      return {
        status: response.status,
        body: await readBoundedText(response, MAX_ROBOTS_BYTES),
      };
    } catch {
      return { status: 0, body: null };
    }
  },
});

export function resetFeedHostBackoff(): void {
  hostPausedUntil.clear();
  hostRequests.clear();
}

export class FeedHttpError extends Error {
  readonly statusCode: number;
  readonly headers?: Headers;
  constructor(status: number, url: string, headers?: Headers) {
    super(`vacancy_source_unreachable: ${status} ${new URL(url).host}`);
    this.statusCode = status;
    this.headers = headers;
  }
}

class FeedRobotsError extends Error {
  constructor(url: string, verdict: string) {
    const target = new URL(url);
    super(`vacancy_source_robots_${verdict}: ${target.host}${target.pathname}`);
    this.name = 'FeedRobotsError';
  }
}

function retryAfterMs(headers: Headers | undefined, now: number): number | undefined {
  const raw = headers?.get('retry-after')?.trim();
  if (!raw) return undefined;
  const seconds = Number(raw);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const at = Date.parse(raw);
  return Number.isNaN(at) ? undefined : Math.max(0, at - now);
}

function isRetryable(err: unknown): boolean {
  if (err instanceof FeedRobotsError) return false;
  if (err instanceof FeedHttpError) return err.statusCode >= 500 || err.statusCode === 429;
  return err instanceof Error; // таймаут, обрыв соединения, TLS
}

interface ClientConfig {
  readonly fetchImpl: FeedFetch;
  readonly sleep: (ms: number) => Promise<void>;
  readonly now: () => number;
  readonly timeoutMs: number;
  readonly retries: number;
  readonly cookies: Map<string, Map<string, string>>;
  readonly robots: RobotsPolicyLoader | null;
}

async function waitForHost(config: ClientConfig, host: string): Promise<void> {
  const until = hostPausedUntil.get(host);
  if (until === undefined) return;
  const wait = until - config.now();
  if (wait > 0) await config.sleep(Math.min(wait, MAX_HOST_BACKOFF_MS));
  hostPausedUntil.delete(host);
}

async function acquireHostRequest(
  config: ClientConfig,
  host: string,
  crawlDelayMs: number,
): Promise<() => void> {
  const state = hostRequests.get(host) ?? { active: 0, nextStartAt: 0, waiters: [] };
  hostRequests.set(host, state);
  while (state.active >= MAX_HOST_IN_FLIGHT) {
    await new Promise<void>((resolve) => state.waiters.push(resolve));
  }
  state.active += 1;

  try {
    let startAt = Math.max(config.now(), state.nextStartAt, hostPausedUntil.get(host) ?? 0);
    state.nextStartAt = startAt + crawlDelayMs;
    while (true) {
      const waitMs = startAt - config.now();
      if (waitMs > 0) await config.sleep(waitMs);
      const pausedUntil = hostPausedUntil.get(host) ?? 0;
      if (pausedUntil <= config.now()) break;
      startAt = Math.max(pausedUntil, state.nextStartAt);
      state.nextStartAt = startAt + crawlDelayMs;
    }
  } catch (error) {
    state.active -= 1;
    state.waiters.shift()?.();
    throw error;
  }

  let released = false;
  return () => {
    if (released) return;
    released = true;
    state.active -= 1;
    state.waiters.shift()?.();
  };
}

function requestInit(
  init: FeedRequestInit,
  accept: string,
  signal: AbortSignal,
  cookie?: string,
): RequestInit {
  const isPost = init.method === 'POST';
  return {
    method: init.method ?? 'GET',
    signal,
    headers: {
      'User-Agent': FEED_USER_AGENT,
      Accept: accept,
      ...(cookie ? { Cookie: cookie } : {}),
      ...(isPost ? { 'Content-Type': 'application/json' } : {}),
      ...init.headers,
    },
    redirect: init.session ? 'manual' : 'follow',
    ...(isPost ? { body: init.bodyText ?? JSON.stringify(init.body ?? {}) } : {}),
  };
}

function setCookieHeaders(headers: Headers): string[] {
  const withSetCookie = headers as Headers & { getSetCookie?: () => string[] };
  if (typeof withSetCookie.getSetCookie === 'function') return withSetCookie.getSetCookie();
  const joined = headers.get('set-cookie');
  return joined ? [joined] : [];
}

function captureCookies(config: ClientConfig, host: string, headers: Headers): void {
  const values = setCookieHeaders(headers);
  if (values.length === 0) return;
  const jar = config.cookies.get(host) ?? new Map<string, string>();
  for (const raw of values) {
    const [pair = '', ...attributes] = raw.split(';');
    const separator = pair.indexOf('=');
    if (separator <= 0) continue;
    const name = pair.slice(0, separator).trim();
    const value = pair.slice(separator + 1).trim();
    const expired = attributes.some((attribute) => {
      const [key, val] = attribute.trim().split('=', 2);
      return (
        (key?.toLowerCase() === 'max-age' && val === '0') ||
        (key?.toLowerCase() === 'expires' &&
          Number.isFinite(Date.parse(val ?? '')) &&
          Date.parse(val ?? '') <= config.now())
      );
    });
    if (expired) jar.delete(name);
    else jar.set(name, value);
  }
  if (jar.size > 0) config.cookies.set(host, jar);
  else config.cookies.delete(host);
}

function cookieHeader(config: ClientConfig, host: string): string | undefined {
  const jar = config.cookies.get(host);
  if (!jar?.size) return undefined;
  return [...jar.entries()].map(([name, value]) => `${name}=${value}`).join('; ');
}

async function fetchOnce(
  config: ClientConfig,
  url: string,
  init: FeedRequestInit,
  accept: string,
): Promise<Response> {
  const host = new URL(url).host.toLowerCase();
  let releaseHost: (() => void) | undefined;
  if (config.robots) {
    const policy = await config.robots.policyFor(url, config.now(), 'openqareer');
    if (policy.verdict !== 'allowed') throw new FeedRobotsError(url, policy.verdict);
    releaseHost = await acquireHostRequest(config, host, (policy.crawlDelaySeconds ?? 0) * 1000);
  } else {
    await waitForHost(config, host);
  }
  try {
    const res = await withRequestTimeout(config.timeoutMs, (signal) =>
      config.fetchImpl(
        url,
        requestInit(init, accept, signal, init.session ? cookieHeader(config, host) : undefined),
      ),
    );
    if (init.session) captureCookies(config, host, res.headers);
    if (res.status === 429 || res.status === 503) {
      const pause = retryAfterMs(res.headers, config.now()) ?? RETRY_BASE_MS * 4;
      hostPausedUntil.set(host, config.now() + Math.min(pause, MAX_HOST_BACKOFF_MS));
    }
    return res;
  } finally {
    releaseHost?.();
  }
}

async function once(
  config: ClientConfig,
  url: string,
  init: FeedRequestInit,
  accept: string,
): Promise<Response> {
  if (!init.session) {
    const response = await fetchOnce(config, url, init, accept);
    if (!response.ok) throw new FeedHttpError(response.status, url, response.headers);
    return response;
  }
  const initialHost = new URL(url).hostname.toLowerCase();
  let nextUrl = url;
  let nextInit = init;
  for (let redirects = 0; redirects <= 6; redirects += 1) {
    const response = await fetchOnce(config, nextUrl, nextInit, accept);
    const location = response.headers.get('location');
    if ([301, 302, 303, 307, 308].includes(response.status) && location) {
      const destination = new URL(location, nextUrl);
      if (destination.protocol !== 'https:' || destination.hostname.toLowerCase() !== initialHost) {
        throw new FeedHttpError(403, destination.toString(), response.headers);
      }
      const switchToGet =
        response.status === 303 ||
        ((response.status === 301 || response.status === 302) && nextInit.method === 'POST');
      nextInit = switchToGet
        ? { ...nextInit, method: 'GET', body: undefined, bodyText: undefined, headers: undefined }
        : nextInit;
      nextUrl = destination.toString();
      continue;
    }
    if (!response.ok) throw new FeedHttpError(response.status, nextUrl, response.headers);
    return response;
  }
  throw new FeedHttpError(310, nextUrl);
}

async function request(
  config: ClientConfig,
  url: string,
  init: FeedRequestInit,
  accept: string,
): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= config.retries; attempt += 1) {
    if (attempt > 0) await config.sleep(RETRY_BASE_MS * 2 ** (attempt - 1));
    try {
      return await once(config, url, init, accept);
    } catch (err) {
      lastError = err;
      if (!isRetryable(err)) throw err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('vacancy_source_unreachable');
}

export function createFeedClient(options: FeedClientOptions = {}): FeedClient {
  const config: ClientConfig = {
    fetchImpl: options.fetchImpl ?? publicFetch,
    sleep:
      options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))),
    now: options.now ?? Date.now,
    timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    retries: options.retries ?? DEFAULT_RETRIES,
    cookies: new Map<string, Map<string, string>>(),
    robots:
      options.robots === undefined ? (options.fetchImpl ? null : FEED_ROBOTS) : options.robots,
  };
  return {
    async getJson(url, init = {}) {
      const body = await (await request(config, url, init, 'application/json')).text();
      try {
        return JSON.parse(body) as unknown;
      } catch {
        throw new Error('vacancy_source_payload_unreadable');
      }
    },
    async getText(url, init = {}) {
      const accept = 'text/html,application/xhtml+xml,application/xml';
      return (await request(config, url, init, accept)).text();
    },
    async getTextResolved(url, init = {}) {
      const accept = 'text/html,application/xhtml+xml,application/xml';
      const response = await request(config, url, init, accept);
      return { text: await response.text(), url: response.url || url };
    },
    async getBytes(url) {
      const res = await request(config, url, {}, 'application/xml,application/gzip,*/*');
      return new Uint8Array(await res.arrayBuffer());
    },
    pause: (ms) => config.sleep(ms),
  };
}
