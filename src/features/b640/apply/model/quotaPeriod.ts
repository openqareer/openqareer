/** g06z «Отклики закончились»: период тарифа из `GET /candidate/billing/quotas`. */
import { pluralRu } from '../../../../../shared/pluralRu';

export interface ApplicationPeriod {
  readonly startedAt: string;
  readonly endsAt: string | null;
  readonly calendarMonth: boolean;
  readonly sent: number;
  readonly invited: number;
}

const MONTHS = [
  'январь',
  'февраль',
  'март',
  'апрель',
  'май',
  'июнь',
  'июль',
  'август',
  'сентябрь',
  'октябрь',
  'ноябрь',
  'декабрь',
] as const;

/** Старый сервер поля не присылает: тогда `null`, и блок остаётся с прежним текстом. */
export function readApplicationPeriod(summary: unknown): ApplicationPeriod | null {
  const value = (summary as { readonly applicationPeriod?: Partial<ApplicationPeriod> } | null)
    ?.applicationPeriod;
  const valid =
    value &&
    typeof value.startedAt === 'string' &&
    !Number.isNaN(Date.parse(value.startedAt)) &&
    typeof value.calendarMonth === 'boolean' &&
    Number.isInteger(value.sent) &&
    Number.isInteger(value.invited);
  return valid ? (value as ApplicationPeriod) : null;
}

export function quotaPeriodText(period: ApplicationPeriod): {
  readonly title: string;
  readonly line: string;
} {
  const month = MONTHS[new Date(period.startedAt).getUTCMonth()];
  const sent = pluralRu(period.sent, ['отклик', 'отклика', 'откликов']);
  const invited = pluralRu(period.invited, ['приглашение', 'приглашения', 'приглашений']);
  return {
    title: `Отклики на ${period.calendarMonth ? month : 'этот период'} закончились`,
    line: `За ${period.calendarMonth ? 'месяц' : 'период'}: ${sent}, ${invited}.`,
  };
}
