import { describe, expect, it, vi } from 'vitest';
import { MaintenanceWorker } from './maintenanceWorker';

describe('MaintenanceWorker placement step (B761)', () => {
  it('runs one part per call, in turn, so their budgets never stack into one stall', () => {
    const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const calls: string[] = [];
    const part = (name: string) => ({
      tick: () => {
        calls.push(name);
        return { done: true, name };
      },
    });
    const worker = new MaintenanceWorker({
      engine: {} as never,
      log,
      placements: part('placements') as never,
      aggregatorCompanies: part('aggregator') as never,
      careersPrune: part('prune') as never,
    });
    for (let call = 0; call < 6; call += 1) worker.runPlacementStep();
    expect(calls).toEqual([
      'placements',
      'aggregator',
      'prune',
      'placements',
      'aggregator',
      'prune',
    ]);
    expect(log.info).toHaveBeenCalledWith(
      { done: true, name: 'aggregator' },
      'aggregator-company-pass',
    );
  });
});
