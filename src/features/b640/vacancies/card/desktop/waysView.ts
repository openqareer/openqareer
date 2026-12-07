import type { HhResumeFitStatus } from '../../../../../../shared/hhCandidateSession';
import type { ApplyWay, WayAction } from '../waysModel';

export interface DeskWay {
  readonly id: ApplyWay['id'];
  readonly title: string;
  readonly sub: string;
  readonly action: WayAction | undefined;
  readonly buttonLabel: string;
  readonly primary: boolean;
}

export interface HhFacts {
  readonly letterReady: boolean;
  /** `undefined` — ещё не читали, `null` — резюме не выбрано. */
  readonly resumeTitle: string | null | undefined;
  readonly resumeFit: HhResumeFitStatus | undefined;
}

const RANK: Readonly<Record<ApplyWay['id'], number>> = { hh: 0, friend: 1, site: 2 };

/** «Письмо готово, резюме «Руководитель проектного офиса» подходит». */
export function hhSub({ letterReady, resumeTitle, resumeFit }: HhFacts): string {
  const tail = resumeFit === 'fits' ? ' подходит' : resumeFit === 'gaps' ? ', есть пропуски' : '';
  const resume =
    resumeTitle === undefined
      ? ''
      : resumeTitle === null
        ? 'резюме hh.ru не выбрано'
        : `резюме «${resumeTitle}»${tail}`;
  const parts = [letterReady ? 'Письмо готово' : '', resume].filter(Boolean).join(', ');
  return parts.charAt(0).toLocaleUpperCase('ru') + parts.slice(1);
}

function viewOf(way: ApplyWay, hh: HhFacts, primary: boolean): DeskWay {
  const base = { id: way.id, action: way.action, primary };
  if (way.id === 'hh') {
    return { ...base, title: 'Через ваш hh.ru', sub: hhSub(hh), buttonLabel: 'Откликнуться' };
  }
  const label = way.action?.label ?? '';
  if (way.id === 'friend') {
    const title = way.title.replace(/^Через знакомого — /u, 'Через знакомого: ');
    return { ...base, title, sub: way.sub ?? '', buttonLabel: label };
  }
  return { ...base, title: way.title, sub: way.sub ?? '', buttonLabel: label };
}

/**
 * Порядок g16: ваш hh.ru, знакомый, сайт; главная кнопка одна — у первого способа с действием.
 * Отклики на месяц кончились и письма ещё нет — кнопки отклика через hh.ru нет.
 */
export function deskWays(
  ways: readonly ApplyWay[],
  hh: HhFacts,
  outOfQuota = false,
): readonly DeskWay[] {
  const blocked = outOfQuota && !hh.letterReady;
  const ordered = [...ways]
    .map((way) => (blocked && way.id === 'hh' ? { ...way, action: undefined } : way))
    .sort((left, right) => RANK[left.id] - RANK[right.id]);
  const main = ordered.find((way) => way.action)?.id;
  return ordered.map((way) => viewOf(way, hh, way.id === main));
}
