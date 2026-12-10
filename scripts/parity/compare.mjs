// Сверка с макетами: эталоны (e2e/b640/parity/mockups.json) против замера сборки (parity-out/*.json).
// Пишет таблицу parity-report/parity.md и parity.json; код выхода всегда 0 (отчёт не блокирует PR).
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const TEXT_ROLES = new Set(['h1', 'h2', 'h3', 'btn', 'chip']);
const STYLE_KEYS = ['fs', 'fw', 'br'];
const GEOMETRY_KEYS = ['x', 'y', 'w', 'h'];
const GEOMETRY_TOLERANCE = 1;
const MIN_COVERAGE = 0.7;
const MAX_SHOWN = 4;

const ROUND_MIN_PX = 999;

/** Круг и таблетка: 50 % и радиус от 999 px рисуются одинаково. */
function radius(value) {
  const px = parseFloat(value);
  return value === '50%' || px >= ROUND_MIN_PX ? 'круг' : value;
}

/**
 * Флажки и переключатели в замере имеют подпись «on»: сравнивать их по подписи нельзя.
 * Вкладки раздела в макете внутри страницы, в сборке они в шапке вне main: не сверяются.
 */
function comparable(item) {
  return item.r !== 'tab' && !(item.r === 'field' && item.t === 'on');
}

function takeMatch(item, pool) {
  const index = pool.findIndex(
    (candidate) =>
      candidate.r === item.r && (item.t === '' ? candidate.t === '' : candidate.t === item.t),
  );
  return index < 0 ? null : pool.splice(index, 1)[0];
}

/**
 * Эталоны сняты на шрифтах рабочей машины, сборка меряется в контейнере CI: ширина текста
 * расходится на 2–4 %. Запас 4 % ширины только у блоков, чья ширина задаётся текстом
 * (кнопки и чипы); у прижатого вправо блока равенство правого края заменяет равенство x.
 * Заголовки, карточки и поля сверяются строго. Применённый запас попадает в таблицу.
 */
const FONT_SLACK = 0.04;
const TEXT_SIZED = new Set(['btn', 'chip']);

/** 'exact' — в допуске 1 px, 'slack' — только с запасом на шрифт, null — расхождение. */
function geometryMatches(key, mock, built) {
  if (!(Math.abs(mock[key] - built[key]) > GEOMETRY_TOLERANCE)) return 'exact';
  if (!TEXT_SIZED.has(mock.r) || mock.t === '' || (key !== 'w' && key !== 'x')) return null;
  const slack = GEOMETRY_TOLERANCE + Math.ceil(mock.w * FONT_SLACK);
  const within = (a, b) => !(Math.abs(a - b) > slack);
  const ok =
    key === 'w'
      ? within(mock.w, built.w)
      : within(mock.x, built.x) || within(mock.x + mock.w, built.x + built.w);
  return ok ? 'slack' : null;
}

/** 13,3333px в макете — размер кнопки браузера по умолчанию, в макете не задан; в сборке это токен шкалы 13 или 14. */
const BROWSER_BUTTON_FS = '13.3333px';
const BUTTON_FS_TOKENS = new Set(['13px', '14px']);

function sameStyle(key, mock, built) {
  if (key === 'br') return radius(mock[key]) === radius(built[key]);
  if (key === 'fs' && mock.fs === BROWSER_BUTTON_FS && mock.r === 'btn') {
    return BUTTON_FS_TOKENS.has(built.fs);
  }
  return mock[key] === built[key];
}

function diffPair(mock, built) {
  const found = STYLE_KEYS.filter((key) => !sameStyle(key, mock, built)).map(
    (key) => `${mock.r} «${mock.t}» ${key}: ${built[key]} вместо ${mock[key]}`,
  );
  let slack = 0;
  for (const key of GEOMETRY_KEYS) {
    const verdict = geometryMatches(key, mock, built);
    if (verdict === 'slack') slack += 1;
    if (verdict === null) {
      found.push(`${mock.r} «${mock.t}» ${key}: ${built[key]} вместо ${mock[key]}`);
    }
  }
  return { found, slack };
}

/** Итог одного состояния: покрытие подписей макета и расхождения у совпавших элементов. */
export function compareState(allMock, builtItems, appOnly = []) {
  // Блоки, которые есть только в приложении (.app): в веб-замер не входят, печатаются отдельно.
  const isAppOnly = (item) =>
    appOnly.some((label) => item.t === label || item.t.startsWith(`${label} `));
  const mockItems = allMock.filter((item) => !isAppOnly(item));
  const onlyApp = allMock.filter(isAppOnly).filter((item) => TEXT_ROLES.has(item.r));
  const pool = builtItems.filter(comparable);
  const matched = [];
  for (const mock of mockItems.filter(comparable)) {
    const built = takeMatch(mock, pool);
    if (built) matched.push([mock, built]);
  }
  const labelled = mockItems
    .filter(comparable)
    .filter((item) => TEXT_ROLES.has(item.r) && item.t !== '');
  const labelledFound = matched.filter(([mock]) => TEXT_ROLES.has(mock.r) && mock.t !== '').length;
  const coverage = labelled.length === 0 ? 1 : labelledFound / labelled.length;
  const pairs = matched.map(([mock, built]) => diffPair(mock, built));
  const diffs = pairs.flatMap((pair) => pair.found);
  const slack = pairs.reduce((sum, pair) => sum + pair.slack, 0);
  const verdict = coverage >= MIN_COVERAGE && diffs.length === 0 ? 'совпадает' : 'не совпадает';
  const missing = labelled
    .filter((item) => !matched.some(([mock]) => mock === item))
    .map((item) => `${item.r} «${item.t}»`);
  return {
    verdict,
    coverage,
    diffs,
    missing,
    slack,
    onlyApp: onlyApp.map((item) => `${item.r} «${item.t}»`),
  };
}

function row(key, width, result) {
  const cover = `${Math.round(result.coverage * 100)} %`;
  const notes = [
    ...result.diffs.slice(0, MAX_SHOWN),
    ...result.missing.slice(0, MAX_SHOWN).map((m) => `нет: ${m}`),
    ...(result.slack > 0 ? [`запас на шрифт применён: ${result.slack}`] : []),
    ...(result.onlyApp?.length > 0
      ? [`только .app (не в веб-замере): ${result.onlyApp.join(', ')}`]
      : []),
  ];
  return `| ${key} | ${width} | ${result.verdict} | ${cover} | ${notes.join('; ') || '—'} |`;
}

function readBuilt(dir, key, width) {
  const name = `${key.replace('#', '__')}@${width}.json`;
  const path = join(dir, name);
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null;
}

function loadAppOnly() {
  const path = join(process.cwd(), 'e2e/b640/parity/appOnly.json');
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {};
}

function verdictOf(mockups, dir, entry) {
  const [key, width] = entry.split('@');
  const built = readBuilt(dir, key, width);
  if (!built) return 'нет фикстуры';
  if (built.error) return 'ошибка сборки';
  return compareState(mockups[entry], built.items ?? [], loadAppOnly()[entry]).verdict;
}

function sectionTable(mockups, dir) {
  const bySection = new Map();
  for (const entry of Object.keys(mockups)) {
    const section = entry.split('#')[0];
    const [, width] = entry.split('@');
    const row = bySection.get(`${section}@${width}`) ?? { ok: 0, total: 0 };
    row.total += 1;
    if (verdictOf(mockups, dir, entry) === 'совпадает') row.ok += 1;
    bySection.set(`${section}@${width}`, row);
  }
  const lines = ['| Раздел | Ширина | Совпадает |', '|---|---|---|'];
  for (const [name, row] of [...bySection].sort()) {
    const [section, width] = name.split('@');
    lines.push(`| ${section} | ${width} | ${row.ok} из ${row.total} |`);
  }
  return lines;
}

export function buildReport(mockups, dir, reasons = {}, appOnly = {}) {
  const rows = [];
  const counts = { совпадает: 0, 'не совпадает': 0, 'нет фикстуры': 0, 'ошибка сборки': 0 };
  for (const entry of Object.keys(mockups).sort()) {
    const [key, width] = entry.split('@');
    const built = readBuilt(dir, key, width);
    if (!built) {
      counts['нет фикстуры'] += 1;
      rows.push(`| ${key} | ${width} | нет фикстуры | — | ${reasons[key] ?? '—'} |`);
    } else if (built.error) {
      counts['ошибка сборки'] += 1;
      rows.push(`| ${key} | ${width} | ошибка сборки | — | ${built.error} |`);
    } else {
      const result = compareState(mockups[entry], built.items ?? [], appOnly[entry]);
      counts[result.verdict] += 1;
      rows.push(row(key, width, result));
    }
  }
  const total = rows.length;
  const sections = sectionTable(mockups, dir);
  const head = [
    `# Сверка с макетами v2: совпадает ${counts['совпадает']} из ${total}`,
    '',
    `Не совпадает: ${counts['не совпадает']}. Нет фикстуры: ${counts['нет фикстуры']}. Ошибка сборки: ${counts['ошибка сборки']}.`,
    'Замер: заголовки, кнопки, вкладки, чипы и поля; подписи сопоставляются по тексту, у совпавших сверяются кегль, вес, радиус и положение и размер блоков x, y, w, h (допуск 1 px).',
    `«Совпадает» — подписей макета нашлось не меньше ${MIN_COVERAGE * 100} % и расхождений нет.`,
    '',
    ...sections,
    '',
    '| Состояние | Ширина | Итог | Подписи | Расхождения |',
    '|---|---|---|---|---|',
  ];
  return { markdown: [...head, ...rows].join('\n') + '\n', counts, total };
}

function main() {
  const root = process.cwd();
  const mockups = JSON.parse(readFileSync(join(root, 'e2e/b640/parity/mockups.json'), 'utf8'));
  const dir = join(root, 'parity-out');
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  const reasonsPath = join(root, 'e2e/b640/parity/reasons.json');
  const reasons = existsSync(reasonsPath) ? JSON.parse(readFileSync(reasonsPath, 'utf8')) : {};
  const report = buildReport(mockups, dir, reasons, loadAppOnly());
  const out = join(root, 'parity-report');
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'parity.md'), report.markdown);
  // Сырой замер сборки лежит рядом с таблицей: разбор расхождений идёт по числам.
  const raw = join(out, 'build');
  mkdirSync(raw, { recursive: true });
  for (const name of readdirSync(dir)) copyFileSync(join(dir, name), join(raw, name));
  writeFileSync(
    join(out, 'parity.json'),
    JSON.stringify({ counts: report.counts, total: report.total, files: readdirSync(dir).length }),
  );
  process.stdout.write(report.markdown);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
