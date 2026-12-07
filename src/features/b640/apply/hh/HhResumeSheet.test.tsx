// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { click, mount, type Mounted } from '../../kit/testDom';
import type { HhPicker } from './useHhResumes';

vi.stubGlobal('matchMedia', (query: string) => ({
  matches: true,
  media: query,
  addEventListener: () => undefined,
  removeEventListener: () => undefined,
}));

const { HhResumeSheet } = await import('./HhResumeSheet');

const picker = (editCount: number | undefined) =>
  ({
    kind: 'choose',
    resumes: [{ id: 'r1', title: 'Руководитель офиса' }],
    review: {
      recommendedId: 'r1',
      resumes: [{ resumeId: 'r1', status: 'gaps', matched: [], missing: ['SQL'], editCount }],
    },
  }) as unknown as HhPicker;

let view: Mounted | null = null;
afterEach(() => {
  view?.unmount();
  view = null;
});

const onCreate = vi.fn();
const open = (editCount: number | undefined, copyId?: string) => {
  view = mount(
    <HhResumeSheet
      picker={picker(editCount)}
      currentId={null}
      saving={false}
      copyId={copyId}
      onCreate={onCreate}
      onClose={() => undefined}
      onSignIn={() => undefined}
      onRetry={() => undefined}
      onChoose={() => undefined}
    />,
  );
  return (
    [...document.querySelectorAll('button')].find(
      (item) => item.textContent === 'Создать резюме под вакансию',
    ) ?? null
  );
};

describe('лист «Каким резюме hh.ru»: «Создать резюме под вакансию» (g06z)', () => {
  it('есть правки — ведёт к созданию с выбранным резюме', () => {
    click(open(2));
    expect(onCreate).toHaveBeenCalledWith(expect.objectContaining({ id: 'r1' }));
  });

  it.each([
    ['править нечем', 0, undefined],
    ['разделы не прочитаны', undefined, undefined],
    ['выбрано уже созданное под вакансию', 2, 'r1'],
  ])('%s: кнопки нет', (_, editCount, copyId) => {
    expect(open(editCount, copyId)).toBeNull();
  });
});
