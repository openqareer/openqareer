// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LetterScreenState } from '../../vacancies/vacancyLetterController';
import { click, mount, type Mounted } from '../kit/testDom';
import type { LetterVariantsState } from './useLetterVariants';

const api = vi.hoisted(() => ({ approveVacancyLetter: vi.fn() }));
const previous = vi.hoisted(() => ({ readPreviousLetter: vi.fn() }));
vi.mock('../../vacancies/vacancyLetterApi', () => api);
vi.mock('./data/previousLetterApi', () => previous);
vi.stubGlobal('matchMedia', (query: string) => ({
  matches: true,
  media: query,
  addEventListener: () => undefined,
  removeEventListener: () => undefined,
}));

const { usePreviousLetter } = await import('./usePreviousLetter');
const { LetterApproved } = await import('./LetterApproved');

const stored = {
  documentId: 'd0',
  recipient: { id: 'p1', name: 'Анна' },
  body: 'Прежнее письмо',
  subject: 'Тема',
  language: 'ru',
  tone: 'confident',
  variantId: null,
};
const keep = vi.fn();
const restore = vi.fn();
const letter = {
  circle: { circle: 3 },
  tone: 'executive',
  draft: { text: 'Новое письмо', workplaces: [{ id: 'w1' }] },
} as unknown as LetterScreenState;
const variants = { restore } as unknown as LetterVariantsState;

function Screen() {
  const controls = usePreviousLetter({
    vacancyId: 'v1',
    savedId: 'd1',
    letter,
    variants,
    keep,
  });
  return <LetterApproved previous={controls.previous} />;
}

let view: Mounted | null = null;
const button = () =>
  [...document.querySelectorAll('button')].find((item) => item.textContent === 'Вернуть прежний') ??
  null;
const open = async () => {
  view = mount(<Screen />);
  await act(async () => undefined);
};

beforeEach(() => {
  vi.resetAllMocks();
  previous.readPreviousLetter.mockResolvedValue({ approval: stored });
});
afterEach(() => {
  view?.unmount();
  view = null;
});

describe('«Письмо одобрено»: «Вернуть прежний» (g06z)', () => {
  it('одобряет прежний текст обычным вызовом и ставит его в поле', async () => {
    api.approveVacancyLetter.mockResolvedValue({ documentId: 'd2' });
    await open();
    click(button());
    await act(async () => undefined);
    expect(api.approveVacancyLetter).toHaveBeenCalledWith('v1', {
      recipient: { id: 'p1', name: 'Анна' },
      circle: 3,
      language: 'ru',
      tone: 'confident',
      subject: 'Тема',
      body: 'Прежнее письмо',
      usedEvidenceIds: [],
      includedWorkplaceIds: ['w1'],
    });
    expect(restore).toHaveBeenCalledWith(null, 'Прежнее письмо');
    expect(keep).toHaveBeenCalledWith({ documentId: 'd2' });
  });

  it.each([
    ['прежнего нет', { approval: null }],
    ['его числа опровергнуты профилем', { approval: { ...stored, factsChanged: true } }],
    ['язык не записан', { approval: { ...stored, language: null } }],
    ['текст тот же', { approval: { ...stored, body: 'Новое письмо' } }],
  ])('%s: кнопки нет', async (_, answer) => {
    previous.readPreviousLetter.mockResolvedValue(answer);
    await open();
    expect(button()).toBeNull();
    expect(document.body.textContent).toContain('Письмо одобрено');
  });

  it('сервер без этого пути: кнопки нет', async () => {
    previous.readPreviousLetter.mockRejectedValue(new Error('404'));
    await open();
    expect(button()).toBeNull();
  });

  it('одобрить не получилось: поле и одобрение не меняются', async () => {
    api.approveVacancyLetter.mockRejectedValue(new Error('offline'));
    await open();
    click(button());
    await act(async () => undefined);
    expect(restore).not.toHaveBeenCalled();
    expect(keep).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain('Прежнее письмо не вернулось');
  });
});
