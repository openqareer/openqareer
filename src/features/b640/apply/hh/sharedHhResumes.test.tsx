// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HhResumeSnapshot } from '../../../../../shared/hhCandidateSession';
import { SharedHhResumes, WithHhResumes } from './sharedHhResumes';
import type { HhResumesState } from './useHhResumes';

const api = vi.hoisted(() => ({
  getHhResumes: vi.fn(),
  saveHhResumes: vi.fn(),
  chooseHhResumeFor: vi.fn(),
  getHhResumeReview: vi.fn(),
}));
const desktop = vi.hoisted(() => ({ readHhResumes: vi.fn() }));
vi.mock('./hhSessionApi', () => api);
vi.mock('./hhDesktop', async (original) => ({
  ...(await original<typeof import('./hhDesktop')>()),
  ...desktop,
}));

const snapshot = (id: string) =>
  ({
    resumes: [{ id: 'r1', title: 'COO' }, { id: 'r2', title: 'CDO' }],
    selected: { id, title: id, text: 'Опыт' },
    readAt: new Date().toISOString(),
  }) as unknown as HhResumeSnapshot;

const roots: Array<ReturnType<typeof createRoot>> = [];
afterEach(() => {
  roots.splice(0).forEach((root) => act(() => root.unmount()));
  vi.clearAllMocks();
});

async function mount() {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const seen: Record<string, HhResumesState> = {};
  const part = (name: string) => (
    <WithHhResumes vacancyId="cluster-1">
      {(resumes) => {
        seen[name] = resumes;
        return null;
      }}
    </WithHhResumes>
  );
  const root = createRoot(document.createElement('div'));
  roots.push(root);
  await act(async () =>
    root.render(
      <SharedHhResumes vacancyId="cluster-1">
        {part('column')}
        {part('send')}
      </SharedHhResumes>,
    ),
  );
  return seen;
}

describe('резюме hh.ru на странице отклика: колонка и отправка', () => {
  it('смена резюме в колонке меняет резюме, с которым уйдёт отклик', async () => {
    api.getHhResumes.mockResolvedValue(snapshot('r1'));
    api.chooseHhResumeFor.mockResolvedValue(snapshot('r2'));
    const seen = await mount();
    expect(seen.send!.snapshot?.selected?.id).toBe('r1');
    await act(async () => seen.column!.pick('r2'));
    expect(seen.send!.snapshot?.selected?.id).toBe('r2');
    expect(api.getHhResumes).toHaveBeenCalledTimes(1);
  });

  it('лист выбора открыт только там, где его открыли', async () => {
    api.getHhResumes.mockResolvedValue(snapshot('r1'));
    desktop.readHhResumes.mockReturnValue(new Promise(() => undefined));
    const seen = await mount();
    await act(async () => seen.send!.openPicker());
    expect(seen.send!.picker.kind).toBe('reading');
    expect(seen.column!.picker.kind).toBe('closed');
  });

  it('отправка, открытая после сбоя загрузки, перечитывает список', async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    api.getHhResumes.mockRejectedValueOnce(new Error('сеть')).mockResolvedValue(snapshot('r1'));
    let send: HhResumesState | undefined;
    const page = (withSend: boolean) => (
      <SharedHhResumes vacancyId="cluster-1">
        {withSend ? (
          <WithHhResumes vacancyId="cluster-1">
            {(resumes) => {
              send = resumes;
              return null;
            }}
          </WithHhResumes>
        ) : null}
      </SharedHhResumes>
    );
    const root = createRoot(document.createElement('div'));
    roots.push(root);
    await act(async () => root.render(page(false)));
    await act(async () => root.render(page(true)));
    expect(send!.snapshot?.selected?.id).toBe('r1');
    expect(api.getHhResumes).toHaveBeenCalledTimes(2);
  });
});
