// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** B795: отправка проверяется только моком — к hh.ru тест не обращается. */
const SCRIPT = readFileSync(join(__dirname, 'hh_chat_send_page.js'), 'utf8');
const REQUEST = {
  chatId: '5100000001',
  idempotencyKey: '6f1b0c9e-2a61-4a3e-9d1b-0f5c3b7a2e10',
  text: 'Удобно в четверг. "Кавычки" и </script>',
};

type Fetch = ReturnType<typeof vi.fn>;

function run(
  fetch: Fetch,
  origin = 'https://hh.ru',
  cookie = '_xsrf=abc%3D; other=1',
  mayStart = true,
) {
  const script = SCRIPT.replace('__MAY_START__', String(mayStart))
    .replace('__SIGNED_IN_SELECTOR__', JSON.stringify('#me'))
    .replace('__REQUEST__', JSON.stringify(REQUEST));
  const execute = new Function(
    'window',
    'document',
    'location',
    'fetch',
    `return ${script.slice(script.indexOf('(function'))}`,
  );
  const page = { querySelector: (s: string) => document.querySelector(s), cookie };
  return () => execute(win, page, { origin }, fetch) as { code: string };
}

let win: Record<string, unknown>;

beforeEach(() => {
  win = {};
  document.body.innerHTML = '<div id="me"></div>';
});

describe('B795 hh_chat_send_page', () => {
  it('sends the reply once, the way the hh.ru chat client does', async () => {
    const fetch = vi.fn(async () => ({ ok: true, status: 200 }));
    const step = run(fetch);
    expect(step()).toEqual({ code: 'waiting' });
    await Promise.resolve();
    expect(step()).toEqual({ code: 'sent' });
    expect(step()).toEqual({ code: 'sent' });
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://chatik.hh.ru/chatik/api/send');
    expect(init).toMatchObject({ method: 'POST', credentials: 'include' });
    expect(init.headers).toMatchObject({ 'X-Xsrftoken': 'abc=' });
    expect(JSON.parse(init.body as string)).toEqual({ ...REQUEST, chatId: 5100000001 });
  });

  it('does not send again when the page was replaced while waiting', () => {
    const fetch = vi.fn();
    expect(run(fetch, 'https://hh.ru', '_xsrf=a', false)()).toEqual({ code: 'unknown' });
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    [403, 'refused'],
    [500, 'error'],
  ])('reports status %i as %s', async (status, code) => {
    const step = run(vi.fn(async () => ({ ok: false, status })));
    step();
    await Promise.resolve();
    expect(step()).toEqual({ code });
  });

  it('says the outcome is unknown when the request breaks off', async () => {
    const step = run(vi.fn(() => Promise.reject(new Error('offline'))));
    step();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(step()).toEqual({ code: 'unknown' });
  });

  it('sends nothing from another site, signed out or in front of a captcha', () => {
    const fetch = vi.fn();
    expect(run(fetch, 'https://evil.example')()).toEqual({ code: 'foreign_page' });
    expect(run(fetch, 'https://hh.ru', '')()).toEqual({ code: 'logged_out' });
    document.body.innerHTML = '<div id="me"></div><div data-qa="captcha-box"></div>';
    expect(run(fetch)()).toEqual({ code: 'captcha' });
    expect(fetch).not.toHaveBeenCalled();
  });
});
