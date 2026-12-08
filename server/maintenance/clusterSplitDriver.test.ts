import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it, vi } from 'vitest';
import {
  checkpointPassive,
  CLUSTER_SPLIT_LAG_WINDOWS,
  CLUSTER_SPLIT_RESUME_MS,
  readClusterSplitConfig,
  runClusterSplitDriver,
} from './clusterSplitDriver';
import type { ClusterSplitStepResult } from '../vacancies/clusterSplitStep';

const GIB = 1024 ** 3;

function stepResult(completed: boolean): ClusterSplitStepResult {
  return {
    stepId: completed ? null : 's',
    scanned: completed ? 0 : 200,
    split: 0,
    pieces: 0,
    skippedCandidateRef: 0,
    skippedIdTaken: 0,
    catalogMoved: 0,
    pages: { kept: 0, redirect: 0, gone: 0, unresolved: 0 },
    newPieceIds: [],
    completed,
    writeMs: completed ? 0 : 120,
  };
}

function probes(overrides: Partial<Parameters<typeof runClusterSplitDriver>[0]> = {}) {
  const log = { info: vi.fn(), warn: vi.fn() };
  const checkpoint = vi.fn();
  const sleep = vi.fn(async () => undefined);
  let calls = 0;
  const step = vi.fn(() => stepResult(++calls > 2));
  const dropClusterSnapshot = vi.fn();
  return {
    log,
    checkpoint,
    sleep,
    step,
    dropClusterSnapshot,
    options: {
      config: readClusterSplitConfig({ CLUSTER_SPLIT_ENABLED: '1' }),
      step,
      dropClusterSnapshot,
      checkpoint,
      sleep,
      log,
      lagP99Ms: () => 10,
      rssBytes: () => 100 * 1024 ** 2,
      walBytes: () => 0,
      isStopped: () => false,
      ...overrides,
    },
  };
}

describe('cluster split config (B752)', () => {
  it('is off by default with safe limits', () => {
    expect(readClusterSplitConfig({})).toEqual({
      enabled: false,
      pauseMs: 2_000,
      walLimitBytes: GIB,
      rssLimitBytes: 1.5 * GIB,
    });
    expect(
      readClusterSplitConfig({ CLUSTER_SPLIT_RSS_LIMIT_BYTES: String(3 * GIB) }),
    ).toMatchObject({ rssLimitBytes: 3 * GIB });
    expect(readClusterSplitConfig({ CLUSTER_SPLIT_ENABLED: '1' })).toMatchObject({ enabled: true });
  });
});

describe('cluster split driver (B752)', () => {
  it('does nothing when the flag is off', async () => {
    const { options, step } = probes({ config: readClusterSplitConfig({}) });
    expect(await runClusterSplitDriver(options)).toEqual({ steps: 0, reason: 'disabled' });
    expect(step).not.toHaveBeenCalled();
  });

  it('the checkpoint does not wait for the write lock another connection holds', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'b752-')), 'wal.db');
    const writer = new DatabaseSync(path);
    writer.exec(
      'PRAGMA journal_mode = WAL; CREATE TABLE t (v); BEGIN IMMEDIATE; INSERT INTO t VALUES (1)',
    );
    const db = new DatabaseSync(path);
    db.exec('PRAGMA busy_timeout = 3000');
    const at = performance.now();
    checkpointPassive(db);
    expect(performance.now() - at).toBeLessThan(1_000);
    writer.exec('COMMIT');
    writer.close();
    db.close();
  });

  it('runs steps with a checkpoint and a pause each, until completed', async () => {
    const { options, checkpoint, sleep, step } = probes();
    expect(await runClusterSplitDriver(options)).toEqual({ steps: 3, reason: 'completed' });
    expect(checkpoint).toHaveBeenCalledTimes(4);
    expect(checkpoint.mock.invocationCallOrder[0]).toBeLessThan(step.mock.invocationCallOrder[0]!);
    expect(sleep).toHaveBeenCalledWith(2_000);
  });

  it('drops the engine cluster snapshot right after every step, before any pause', async () => {
    const order: string[] = [];
    const { options } = probes({
      step: vi.fn(() => {
        order.push('step');
        return stepResult(order.length > 4);
      }),
      dropClusterSnapshot: () => order.push('drop'),
      sleep: async () => {
        order.push('sleep');
      },
    });
    await runClusterSplitDriver(options);
    expect(order).toEqual(['step', 'drop', 'sleep', 'step', 'drop', 'sleep', 'step', 'drop']);
  });

  it.each([
    ['event_loop_lag', (high: () => boolean) => ({ lagP99Ms: () => (high() ? 250 : 10) })],
    ['rss', (high: () => boolean) => ({ rssBytes: () => (high() ? 1.6 * GIB : GIB) })],
    ['wal', (high: () => boolean) => ({ walBytes: () => (high() ? 2 * GIB : 0) })],
  ])('waits five minutes after %s and goes on to completed', async (reason, probe) => {
    // Перегрузка держится два шага подряд и проходит после второй паузы.
    let waits = 0;
    const sleep = vi.fn(async (ms: number) => {
      if (ms === CLUSTER_SPLIT_RESUME_MS) waits += 1;
    });
    let calls = 0;
    const { options, log } = probes({
      ...probe(() => waits < 2),
      sleep,
      step: vi.fn(() => stepResult(++calls > 3)),
    });
    expect(await runClusterSplitDriver(options)).toEqual({ steps: 4, reason: 'completed' });
    expect(CLUSTER_SPLIT_RESUME_MS).toBe(5 * 60_000);
    expect(waits).toBe(2);
    expect(log.warn).toHaveBeenCalledTimes(2);
    expect(log.warn).toHaveBeenCalledWith(
      expect.objectContaining({ reason, resumeInMs: CLUSTER_SPLIT_RESUME_MS }),
      'cluster_split_paused',
    );
  });

  it('a background stall in some windows does not pause: one quiet window is enough', async () => {
    // Чтения после шага отбрасываются; из окон паузы тихое — только последнее.
    let reads = 0;
    const { options, log } = probes({
      lagP99Ms: () => (++reads % (CLUSTER_SPLIT_LAG_WINDOWS + 1) === 0 ? 10 : 1_800),
    });
    expect(await runClusterSplitDriver(options)).toEqual({ steps: 3, reason: 'completed' });
    expect(log.warn).not.toHaveBeenCalled();
  });

  it('stops during the five minute wait when the process shuts down', async () => {
    let stopped = false;
    const { options, step } = probes({
      walBytes: () => 2 * GIB,
      sleep: async () => {
        stopped = true;
      },
      isStopped: () => stopped,
    });
    expect(await runClusterSplitDriver(options)).toEqual({ steps: 1, reason: 'stopped' });
    expect(step).toHaveBeenCalledTimes(1);
  });

  it('its own step blocking the loop (planning a large cluster) does not pause it', async () => {
    // Первое чтение после шага — задержка самого шага, второе — задержка за паузу.
    let reads = 0;
    const { options, log } = probes({ lagP99Ms: () => (++reads % 2 === 1 ? 7_800 : 10) });
    expect(await runClusterSplitDriver(options)).toEqual({ steps: 3, reason: 'completed' });
    expect(log.info).toHaveBeenCalledWith(
      { steps: 3, maxWriteMs: 120, pagesUnresolved: 0 },
      'cluster_split_completed',
    );
  });

  it('pauses when the step asks to stop', async () => {
    const { options } = probes({ step: () => ({ ...stepResult(false), stop: true }) });
    expect(await runClusterSplitDriver(options)).toEqual({ steps: 1, reason: 'step_stop' });
  });
});
