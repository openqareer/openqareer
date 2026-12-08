import { lookup as dnsLookup } from 'node:dns/promises';
import type { LookupFunction } from 'node:net';
import { Agent, type Dispatcher } from 'undici';
import { isPublicAddress as defaultIsPublicAddress, isPublicHost } from './publicHost';

/**
 * Единый выход к хостам, которые задаёт внешний сайт (доски вакансий, SSRF):
 * только https и публичное имя; адреса из DNS проверяются при открытии самого
 * сокета (подмена ответа между проверкой и соединением невозможна); редиректы
 * идут через тот же dispatcher и проходят те же проверки.
 */

type ResolveAll = (host: string) => Promise<ReadonlyArray<{ address: string; family: number }>>;

export interface PublicDispatcherOptions {
  readonly resolve?: ResolveAll;
  readonly isPublicAddress?: (address: string) => boolean;
  readonly allowUrl?: (url: URL) => boolean;
}

const REJECTED = 'vacancy_source_host_not_public';

export function isPublicHttpsUrl(url: URL): boolean {
  return url.protocol === 'https:' && isPublicHost(url);
}

function checkedLookup(resolve: ResolveAll, isPublic: (address: string) => boolean): LookupFunction {
  return (hostname, options, callback) => {
    resolve(hostname).then(
      (addresses) => {
        if (addresses.length === 0 || !addresses.every(({ address }) => isPublic(address))) {
          callback(new Error(REJECTED), '', 0);
        } else if (options.all) {
          callback(null, addresses.map((entry) => ({ ...entry })));
        } else {
          callback(null, addresses[0]!.address, addresses[0]!.family);
        }
      },
      (error: unknown) => callback(error instanceof Error ? error : new Error(REJECTED), '', 0),
    );
  };
}

export function createPublicDispatcher(options: PublicDispatcherOptions = {}): Dispatcher {
  const resolve = options.resolve ?? ((host: string) => dnsLookup(host, { all: true }));
  const allowUrl = options.allowUrl ?? isPublicHttpsUrl;
  const lookup = checkedLookup(resolve, options.isPublicAddress ?? defaultIsPublicAddress);
  // IP-литерал не проходит через lookup: его отсекает проверка адреса запроса.
  return new Agent({ connect: { lookup } }).compose((dispatch) => (request, handler) => {
    if (!allowUrl(new URL(String(request.origin)))) throw new Error(REJECTED);
    return dispatch(request, handler);
  });
}

type Guard = (fetchImpl: typeof fetch) => typeof fetch;

function createGuard(allowUrl: (url: URL) => boolean): Guard {
  const dispatcher = createPublicDispatcher({ allowUrl });
  const guarded = new WeakMap<typeof fetch, typeof fetch>();
  // Один fetch — одна обёртка: кэши, ключом которых служит fetch, продолжают работать.
  return (fetchImpl) => {
    const known = guarded.get(fetchImpl);
    if (known) return known;
    const wrapped = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : input);
      if (!allowUrl(url)) throw new Error(REJECTED);
      return fetchImpl(input, { ...init, dispatcher } as RequestInit);
    }) as typeof fetch;
    guarded.set(fetchImpl, wrapped);
    guarded.set(wrapped, wrapped);
    return wrapped;
  };
}

/** Доски и ленты: только https. */
export const guardFetch = createGuard(isPublicHttpsUrl);
/** Сайты компаний и ссылки из лент: там встречается http, остальные проверки те же. */
export const guardWebFetch = createGuard(isPublicHost);

// Глобальный fetch берётся в момент вызова: подмены в тестах продолжают действовать.
const globalFetch: typeof fetch = (input, init) => globalThis.fetch(input, init);
export const publicFetch = guardFetch(globalFetch);
export const publicWebFetch = guardWebFetch(globalFetch);
