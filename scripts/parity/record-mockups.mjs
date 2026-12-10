// Переснимает эталоны макетов v2 для одной ширины (по умолчанию 390) воспроизводимо:
// на каждое состояние новая страница, окно задаётся ДО goto, поэтому g2-m.js строит нужную раскладку.
//   node scripts/parity/record-mockups.mjs <папка-v2> [ширина=390] [--dry]
// --add=page#state,...: снять и добавить новые эталоны (страница.html из папки v2).
// --dry: только сравнить с mockups.json и напечатать, сколько эталонов изменилось, без записи.
import { chromium } from 'playwright';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyParityFont } from '../../e2e/b640/parity/parityFont.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const V2 = process.argv[2];
const WIDTH = Number(process.argv[3] && !process.argv[3].startsWith('--') ? process.argv[3] : 390);
const DRY = process.argv.includes('--dry');
if (!V2) throw new Error('usage: record-mockups.mjs <v2-dir> [width] [--dry]');

const jsonPath = join(here, '../../e2e/b640/parity/mockups.json');
const src = readFileSync(join(here, '../../e2e/b640/parity/measureSource.ts'), 'utf8');
const MEASURE = src.match(/MEASURE_SOURCE = `([\s\S]*?)`;/)[1].replace(/\\\\/g, '\\');
const base = JSON.parse(readFileSync(jsonPath, 'utf8'));

const FILES = { today: ['today.html', 'today-start.html'] };
const fileFor = (page, state) => {
  const cands = FILES[page] ?? [`${page}.html`];
  return (
    cands.find(
      (f) =>
        existsSync(join(V2, f)) && readFileSync(join(V2, f), 'utf8').includes(`id="st-${state}"`),
    ) ?? cands[0]
  );
};

const server = createServer((req, res) => {
  const p = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '');
  try {
    const body = readFileSync(join(V2, p));
    res.setHeader(
      'content-type',
      p.endsWith('.css')
        ? 'text/css'
        : p.endsWith('.js')
          ? 'text/javascript'
          : 'text/html; charset=utf-8',
    );
    res.end(body);
  } catch {
    res.statusCode = 404;
    res.end();
  }
}).listen(0);
const port = server.address().port;

const browser = await chromium.launch();
const out = { ...base };
let changed = 0,
  same = 0,
  failed = [];
const added = (process.argv.find((a) => a.startsWith('--add=')) ?? '')
  .slice(6)
  .split(',')
  .filter(Boolean)
  .map((k) => `${k}@${WIDTH}`);
const keys = [...new Set([...Object.keys(base).filter((k) => k.endsWith(`@${WIDTH}`)), ...added])];
for (const key of keys) {
  const [page, rest] = key.split('#');
  const state = rest.split('@')[0];
  const ctx = await browser.newContext({
    viewport: { width: WIDTH, height: 844 },
    deviceScaleFactor: 1,
    colorScheme: 'dark',
  });
  const p = await ctx.newPage();
  try {
    await p.goto(`http://localhost:${port}/${fileFor(page, state)}#${state}`, {
      waitUntil: 'load',
    });
    await p.evaluate(() => document.fonts.ready);
    await p.waitForTimeout(400);
    await applyParityFont(p);
    const root = page === 'consultant' ? 'aside.b6-panel' : 'main';
    const m = await p.evaluate(`${MEASURE}(${JSON.stringify(root)})`);
    if (!m) {
      failed.push(key);
      continue;
    }
    if (JSON.stringify(m) === JSON.stringify(base[key])) same++;
    else {
      changed++;
      out[key] = m;
    }
  } catch (e) {
    failed.push(`${key}: ${e.message}`);
  }
  await ctx.close();
}
await browser.close();
server.close();
console.log(JSON.stringify({ width: WIDTH, total: keys.length, same, changed, failed }, null, 1));
if (!DRY) writeFileSync(jsonPath, JSON.stringify(out) + '\n');
if (process.env.PARITY_DUMP) writeFileSync(process.env.PARITY_DUMP, JSON.stringify(out));
