import type { ApplicationView } from '../../../applications/applicationsApi';
import type { MatchedVacancyItem } from '../../../coach/cabinetTypes';
import type { ResumeDraft } from '../../../resume/resumeTypes';
import type { TodayQueueItem } from '../../../today/todayApi';
import { isPersonName } from '../../../today/todayFormat';
import { pluralRu } from '../../../../../shared/pluralRu';
import type { CandidateStatusId } from '../../../../../shared/candidateStatus';
import { buildNodePath } from '../../routes';
import { leadText, queueAction } from '../todayModel';
import type { ResponseEvent } from '../responseEventsModel';

/** «Сегодня» на 1440 по макету B813 v2 (today.html): карточка главного дела и список дел. */

export interface WideLead {
  readonly title: string;
  readonly text: string | null;
  readonly label: string;
  readonly path: string;
}

export interface WideRow {
  readonly key: string;
  readonly title: string;
  readonly sub: string;
  readonly label: string;
  readonly path: string;
}

function companyOf(item: TodayQueueItem): string | null {
  const company = item.company?.trim();
  return company && !isPersonName(company) ? company : null;
}

/** Компания не названа — отклик называется по должности. */
function responseTitle(company: string | null, role: string): string {
  if (company) return `Отклик в «${company}»`;
  return role.trim() ? `Отклик на «${role.trim()}»` : 'Отклик';
}

/** Отклик с письмом: черновик или одобренное; остальные дела называются как в очереди. */
function letterStep(item: TodayQueueItem): 'draft' | 'approved' | null {
  if (!item.applicationId) return null;
  if (item.material === 'letter_draft') return 'draft';
  return item.material === 'cover_letter' ? 'approved' : null;
}

export function wideLead(item: TodayQueueItem): WideLead {
  const action = queueAction(item);
  const step = letterStep(item);
  const title = responseTitle(companyOf(item), item.title);
  if (step === 'draft') {
    return {
      title: `${title} почти готов`,
      text: 'Письмо и резюме собраны под вакансию. Проверьте их и откликнитесь.',
      label: 'Проверить и откликнуться',
      path: action.path,
    };
  }
  if (step === 'approved') {
    return {
      title: `${title} готов`,
      text: 'Письмо и резюме одобрены.',
      label: 'Откликнуться',
      path: action.path,
    };
  }
  const text = [action.sub, leadText(item)].filter(Boolean).join(' · ');
  return { title: action.title, text: text || null, label: action.label, path: action.path };
}

function postTitle(title: string): string {
  return /^(о|об|про)\s/u.test(title) ? `Пост ${title}` : `Пост «${title}»`;
}

export function wideRow(item: TodayQueueItem, index: number): WideRow {
  const action = queueAction(item);
  const key = `${item.applicationId ?? item.draftId ?? item.clusterId ?? item.title}-${index}`;
  const step = letterStep(item);
  const base = { key, path: action.path };
  if (step) {
    return {
      ...base,
      title: responseTitle(companyOf(item), item.title),
      sub: step === 'draft' ? 'Письмо и резюме готовы к проверке' : 'Письмо и резюме одобрены',
      label: step === 'draft' ? 'Проверить' : 'Откликнуться',
    };
  }
  if (item.kind === 'linkedin_post') {
    return { ...base, title: postTitle(item.title), sub: 'Черновик готов', label: 'Открыть пост' };
  }
  return { ...base, title: action.title, sub: action.sub, label: action.label };
}

/** Отклики, которые кандидат отправляет сам (B787): строки того же списка дел. */
export function manualRow(event: ResponseEvent): WideRow {
  return {
    key: event.id,
    title: responseTitle(event.employer, event.role),
    sub: event.why,
    label: event.action.label,
    path: event.action.path,
  };
}

export interface OfferNotice {
  readonly company: string;
  readonly path: string;
}

/** Пришедший оффер без ответа: первая карточка со стадией «оффер». */
export function offerNotice(items: readonly ApplicationView[]): OfferNotice | null {
  const offer = items.find((item) => item.stage === 'offer');
  const company = offer?.vacancy?.company?.trim();
  return offer && company ? { company, path: buildNodePath('o06') } : null;
}

export type PromptKind = 'role' | 'roles' | 'switch' | 'goal';

export interface PromptInput {
  readonly status: CandidateStatusId;
  /** Роли поиска; `null` — ещё не прочитаны. */
  readonly searchRoles: readonly string[] | null;
  readonly targetProfession: string | null;
  /** Есть цель или план 90 дней; `null` — ещё не прочитано. */
  readonly hasPlan: boolean | null;
  readonly skipped: boolean;
}

/** Макеты w1–w4: вопрос статуса, на который кандидат ещё не ответил. */
export function promptFor(input: PromptInput): PromptKind | null {
  if (input.skipped) return null;
  const noRole = input.searchRoles !== null && input.searchRoles.length === 0;
  if (input.status === 'job_search') return noRole ? 'role' : null;
  if (input.status === 'choosing_role') return noRole ? 'roles' : null;
  if (input.status === 'changing_profession') return input.targetProfession ? null : 'switch';
  if (input.status === 'working') return input.hasPlan === false ? 'goal' : null;
  return null;
}

function yearsBetween(start: string | undefined, end: string | undefined, now: Date): number {
  const from = start ? Date.parse(start) : Number.NaN;
  const to = end ? Date.parse(end) : now.getTime();
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) return 0;
  return Math.round((to - from) / (365.25 * 86_400_000));
}

const TAGS_SHOWN = 2;

/** «Проектный офис, «Норд Строй» · 8 лет»: два последних места из резюме. */
export function experienceTags(draft: ResumeDraft | null, now: Date): readonly string[] {
  return (draft?.experience ?? []).slice(0, TAGS_SHOWN).flatMap((place) => {
    const name = [place.title?.trim(), place.employer ? `«${place.employer.trim()}»` : null]
      .filter(Boolean)
      .join(', ');
    if (!name) return [];
    const years = yearsBetween(place.startDate, place.current ? undefined : place.endDate, now);
    return [years > 0 ? `${name} · ${pluralRu(years, ['год', 'года', 'лет'])}` : name];
  });
}

const WEEK_MS = 7 * 86_400_000;
const ROWS = 3;

function observedAt(item: MatchedVacancyItem): number {
  const time = Date.parse(item.cluster.firstObservedAt ?? '');
  return Number.isNaN(time) ? 0 : time;
}

/** Три вакансии недели в порядке подборки; за неделю ничего — три первые строки подборки. */
export function freshRows(
  items: readonly MatchedVacancyItem[],
  now: Date,
): readonly MatchedVacancyItem[] {
  const week = items.filter((item) => now.getTime() - observedAt(item) <= WEEK_MS);
  return (week.length > 0 ? week : items).slice(0, ROWS);
}
