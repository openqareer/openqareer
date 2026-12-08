import { describe, expect, it } from 'vitest';
import {
  buildResumeStructurer,
  FragmentChainStructurer,
  QueuedResumeStructurer,
  type FragmentedResumeStructurer,
  type ResumeStructurer,
} from './resumeStructurer';
import type { HygienicResumeStructurer } from './hygienicResumeStructurer';

const SECRET = 'Ivan Petrov, Acme';
const stage = (model: string, answers: boolean): ResumeStructurer => ({
  provenance: { provider: 'openrouter', model, promptRevision: 'r1' },
  structure: async () =>
    answers ? ({ fullName: SECRET, experience: [{ employer: 'Acme' }] } as never) : null,
});

describe('журнал разбора резюме (B814)', () => {
  it.each([
    ['whole', QueuedResumeStructurer],
    ['fragment', FragmentChainStructurer],
  ] as const)('%s: одна строка с ответившей моделью и без текста резюме', async (read, Chain) => {
    const lines: string[] = [];
    await new Chain([stage('a', false), stage('b', true)], (line) => lines.push(line)).structure(
      SECRET,
    );
    expect(lines.map((line) => JSON.parse(line))).toEqual([
      { event: 'resume-reader', read, provider: 'openrouter', model: 'b', stage: 2 },
    ]);
    expect(lines.join('')).not.toContain('Acme');
  });

  it('молчание всей цепочки не называет модель', async () => {
    const lines: string[] = [];
    await new QueuedResumeStructurer([stage('a', false)], (line) => lines.push(line)).structure(
      SECRET,
    );
    expect(lines).toEqual([]);
  });

  it('боевая сборка знает провайдера каждой ступени', () => {
    const built = buildResumeStructurer({ providerCredentials: { openrouter: 'sk-or-test-key' } });
    const whole = ((built as HygienicResumeStructurer).inner as FragmentedResumeStructurer)
      .whole as QueuedResumeStructurer;
    expect(whole.stages.map((item) => item.provenance?.provider)).toContain('openrouter');
    expect(whole.stages.every((item) => item.provenance?.provider)).toBe(true);
  });
});
