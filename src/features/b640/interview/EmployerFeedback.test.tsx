// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { click, mount, type Mounted } from '../kit/testDom';
import { EmployerFeedback } from './EmployerFeedback';

const save = vi.hoisted(() => vi.fn());
vi.mock('./data/debriefApi', () => ({ saveEmployerFeedback: save }));

let view: Mounted | null = null;
afterEach(() => {
  view?.unmount();
  save.mockReset();
});

const text = () => view!.container.textContent ?? '';
const button = (label: string) =>
  [...view!.container.querySelectorAll('button')].find((item) => item.textContent === label) ??
  null;
const area = () => view!.container.querySelector('textarea');
function type(value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
  act(() => {
    setter.call(area(), value);
    area()!.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const render = (value: string | null, onSaved = vi.fn()) => {
  view = mount(<EmployerFeedback responseId="r1" text={value} onSaved={onSaved} />);
  return onSaved;
};

describe('«Отзыв работодателя»', () => {
  it('отзыва нет: заголовок и «Добавить отзыв», поле открывается и закрывается на месте', () => {
    render(null);
    expect(text()).toContain('Отзыв работодателя');
    expect(area()).toBeNull();
    click(button('Добавить отзыв'));
    expect(area()?.maxLength).toBe(2000);
    expect(button('Сохранить')?.disabled).toBe(true);
    click(button('Отмена'));
    expect(area()).toBeNull();
    expect(button('Добавить отзыв')).not.toBeNull();
  });

  it('отзыв есть: текст в кавычках и тихое «Изменить», без приписок', () => {
    render('Сильный опыт запуска');
    expect(view!.container.querySelector('p')?.textContent).toBe('«Сильный опыт запуска»');
    expect(text()).toBe('Отзыв работодателя«Сильный опыт запуска»Изменить');
    click(button('Изменить'));
    expect(area()?.value).toBe('Сильный опыт запуска');
  });

  it('кавычки кандидата не удваиваются', () => {
    render('«Мало про команды»');
    expect(view!.container.querySelector('p')?.textContent).toBe('«Мало про команды»');
  });

  it('сохраняет и отдаёт новый разбор наружу', async () => {
    const next = { employerFeedback: 'Беру' };
    save.mockResolvedValue(next);
    const onSaved = render(null);
    click(button('Добавить отзыв'));
    type('  Беру  ');
    await act(async () => button('Сохранить')!.click());
    expect(save).toHaveBeenCalledWith('r1', 'Беру');
    expect(onSaved).toHaveBeenCalledWith(next);
    expect(area()).toBeNull();
  });

  it('ошибка сохранения: сообщение на месте, набранное не теряется', async () => {
    save.mockRejectedValue(new Error('offline'));
    const onSaved = render(null);
    click(button('Добавить отзыв'));
    type('Перезвонят в среду');
    await act(async () => button('Сохранить')!.click());
    expect(text()).toContain('Отзыв не сохранился.');
    expect(area()?.value).toBe('Перезвонят в среду');
    expect(onSaved).not.toHaveBeenCalled();
  });
});
