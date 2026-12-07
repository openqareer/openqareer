/** Тексты блоков «Состояния» окна отклика на 390 (apply.html, g06z): только из имеющихся данных. */
import { pluralRu } from '../../../../../shared/pluralRu';
import type { ApplicationFunnel } from '../../../applications/applicationsApi';

const count = (value: number, forms: [string, string, string]) => pluralRu(value, forms);

export function hhConfirmLine(resumeTitle: string | undefined, answers: number): string {
  const resume = resumeTitle ? `резюме «${resumeTitle}»` : 'резюме';
  if (answers === 0) return `Письмо и ${resume}`;
  return `Письмо, ${resume} и ${count(answers, ['ответ', 'ответа', 'ответов'])} анкеты`;
}

/** Воронка считает всё время, а не месяц: «за месяц» здесь не пишется. */
export function quotaLine(
  funnel: Pick<ApplicationFunnel, 'applied' | 'responded' | 'interview' | 'offer' | 'rejected'>,
): string {
  const invited = funnel.interview + funnel.offer;
  const sent = funnel.applied + funnel.responded + invited + funnel.rejected;
  return `${count(sent, ['отклик', 'отклика', 'откликов'])}, ${count(invited, ['приглашение', 'приглашения', 'приглашений'])}.`;
}

interface Fit {
  readonly status: string;
  readonly matched: readonly string[];
  readonly missing: readonly string[];
}

export function resumeFitLine(fit: Fit | undefined): string | null {
  if (!fit || fit.status === 'unread') return null;
  if (fit.status !== 'fits') {
    return fit.missing.length > 0 ? `Есть пропуски: нет ${fit.missing.join(', ')}` : null;
  }
  const total = fit.matched.length + fit.missing.length;
  if (total === 0) return null;
  return `Подходит: ${fit.matched.length} из ${count(total, ['требования', 'требований', 'требований'])}`;
}

export const editsReadyLine = (edits: number): string =>
  `${count(edits, ['правка готова', 'правки готовы', 'правок готово'])} для hh.ru`;

export const chatReadyLine = (questions: number): string =>
  `${count(questions, ['вопрос', 'вопроса', 'вопросов'])}, ответы готовы`;

export const missingRequiredLine = (questions: readonly string[]): string =>
  `Ответьте на обязательные: ${questions.map((text) => `«${text}»`).join(', ')}`;
