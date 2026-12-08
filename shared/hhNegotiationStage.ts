import type { ApplicationStage } from './applicationStage';

/**
 * B795: состояние отклика из списка откликов hh.ru → этап «Откликов». Этап только движется
 * вперёд; неизвестное состояние и «Отклик» ничего не меняют.
 */
const HH_STAGES: Readonly<Record<string, ApplicationStage>> = {
  INVITATION: 'responded',
  ASSESSMENT: 'responded',
  PHONE_INTERVIEW: 'interview',
  INTERVIEW: 'interview',
  OFFER: 'offer',
  HIRED: 'offer',
  DISCARD: 'rejected',
};

const FROM: Partial<Record<ApplicationStage, readonly ApplicationStage[]>> = {
  responded: ['applied'],
  interview: ['applied', 'responded'],
  offer: ['applied', 'responded', 'interview'],
  rejected: ['applied', 'responded', 'interview'],
};

export const HH_STATE_MAX_LENGTH = 40;

export function hhNextStage(current: ApplicationStage, lastState: string): ApplicationStage | null {
  const next = Object.hasOwn(HH_STAGES, lastState) ? HH_STAGES[lastState]! : null;
  return next && FROM[next]?.includes(current) ? next : null;
}
