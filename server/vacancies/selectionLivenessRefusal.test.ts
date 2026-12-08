import { describe, expect, it } from 'vitest';
import { HhVacancyDescriptionLoader, type HhRefusalShape } from './hhVacancyDescription';
import { runSelectionLiveness, type LivenessVerdict } from './selectionLiveness';

const run = async (verdicts: Record<string, LivenessVerdict>) => {
  const refused: string[] = [];
  const report = await runSelectionLiveness({
    due: () => Object.keys(verdicts),
    check: async (id) => verdicts[id]!,
    retire: () => undefined,
    markChecked: () => undefined,
    markTried: () => undefined,
    markRefused: (id) => refused.push(id),
    stopped: () => false,
  });
  return { report, refused };
};

describe('B797: отказ и пауза площадки различаются', () => {
  it('настоящий отказ засчитывает попытку строки и называется в отчёте', async () => {
    const { report, refused } = await run({ 'src-hh-search:1': 'refused' });
    expect(refused).toEqual(['src-hh-search:1']);
    expect(report).toMatchObject({ blocked: true, blockedBy: ['hh:refused'] });
  });

  it('пауза попытку не тратит', async () => {
    const { report, refused } = await run({ 'src-hh-search:1': 'blocked' });
    expect(refused).toEqual([]);
    expect(report).toMatchObject({ blocked: true, blockedBy: ['hh:pause'] });
  });

  it('вид отказного ответа уходит в журнал без текста страницы; пауза строк не пишет', async () => {
    const shapes: HhRefusalShape[] = [];
    const loader = new HhVacancyDescriptionLoader({
      transport: async () => ({ status: 200, body: '<h1>Secret captcha</h1>', via: 'fallback' }),
      sleep: async () => undefined,
      onRefusal: (shape) => shapes.push(shape),
    });
    expect(await loader.load('https://hh.ru/vacancy/1')).toMatchObject({ blocked: 'refused' });
    expect(await loader.load('https://hh.ru/vacancy/2')).toMatchObject({ blocked: 'backoff' });
    expect(shapes).toEqual([
      { code: 200, route: 'fallback', captcha: true, vacancyState: false, length: 23 },
    ]);
    expect(JSON.stringify(shapes)).not.toContain('Secret');
  });
});
