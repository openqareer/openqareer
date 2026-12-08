import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPublicDispatcher, guardFetch, guardWebFetch, isPublicHttpsUrl } from './publicFetch';

const INTERNAL = [
  'https://localhost/x',
  'https://127.0.0.1/x',
  'https://2130706433/x',
  'https://10.1.2.3/x',
  'https://169.254.169.254/latest/meta-data',
  'https://192.168.0.10/x',
  'https://[::1]/x',
  'https://[::ffff:127.0.0.1]/x',
  'https://metadata.internal/x',
  'https://acme.eploy.net:8443/x',
  'http://acme.eploy.net/live-jobs.xml',
];
const BOARDS = [
  'https://acme.eploy.net/live-jobs.xml',
  'https://careers.eploy.co.uk/live-jobs.xml',
  'https://acme.catsone.com/careers',
  'https://prod-kong.internal.talentreef.com/apply',
  'https://olx_uz.global.huntflow.io/_payload.json',
];

describe('исходящие запросы к хостам с чужих страниц (SSRF)', () => {
  it('отклоняет внутренние адреса и не https до запроса', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    const guarded = guardFetch(fetchImpl);
    for (const url of INTERNAL) {
      await expect(guarded(url), url).rejects.toThrow('vacancy_source_host_not_public');
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('пропускает настоящие доски и сохраняет параметры запроса', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response('ok'));
    const guarded = guardFetch(fetchImpl);
    for (const url of BOARDS) {
      expect(isPublicHttpsUrl(new URL(url)), url).toBe(true);
      await guarded(url, { method: 'POST' });
      expect(fetchImpl).toHaveBeenLastCalledWith(url, expect.objectContaining({ method: 'POST' }));
    }
  });

  it('для сайтов компаний пускает http, но не внутренние адреса', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response('ok'));
    const guarded = guardWebFetch(fetchImpl);
    await guarded('http://acme.com/careers');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    for (const url of ['http://localhost/', 'http://[::ffff:7f00:1]/', 'http://10.0.0.1/']) {
      await expect(guarded(url), url).rejects.toThrow('vacancy_source_host_not_public');
    }
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('отдаёт одну обёртку на один fetch: кэши по fetch не сбрасываются', () => {
    const fetchImpl = vi.fn<typeof fetch>();
    expect(guardFetch(fetchImpl)).toBe(guardFetch(fetchImpl));
  });
});

describe('соединение проверяется по ответу DNS и на каждом редиректе', () => {
  let server: Server | undefined;
  afterEach(() => new Promise<void>((done) => (server ? server.close(() => done()) : done())));

  async function listen(location?: string): Promise<{ port: number; hits: () => number }> {
    let hits = 0;
    server = createServer((_request, response) => {
      hits += 1;
      if (location) response.writeHead(302, { location }).end();
      else response.end('secret');
    });
    await new Promise<void>((done) => server!.listen(0, '127.0.0.1', done));
    return { port: (server.address() as AddressInfo).port, hits: () => hits };
  }

  const loopback = async () => [{ address: '127.0.0.1', family: 4 }];
  const get = (url: string, dispatcher: unknown) => fetch(url, { dispatcher } as RequestInit);

  it('имя вроде 127.0.0.1.nip.io не соединяется с внутренним адресом', async () => {
    const { port, hits } = await listen();
    const dispatcher = createPublicDispatcher({ resolve: loopback, allowUrl: () => true });
    await expect(get(`http://127.0.0.1.nip.io:${port}/`, dispatcher)).rejects.toThrow();
    expect(hits()).toBe(0);
  });

  it('редирект на внутренний адрес отклоняется той же проверкой', async () => {
    const { port, hits } = await listen('http://169.254.169.254/latest/meta-data');
    const seen: string[] = [];
    const dispatcher = createPublicDispatcher({
      resolve: loopback,
      isPublicAddress: () => true,
      allowUrl: (url) => {
        seen.push(url.hostname);
        return url.hostname === 'board.example';
      },
    });
    await expect(get(`http://board.example:${port}/`, dispatcher)).rejects.toThrow();
    expect(seen).toEqual(['board.example', '169.254.169.254']);
    expect(hits()).toBe(1);
  });
});
