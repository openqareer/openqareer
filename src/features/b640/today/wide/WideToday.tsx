import { useMemo } from 'react';
import type { CandidateStatusToday } from '../../../../../shared/candidateStatus';
import { loadCampaign } from '../../career/careerApi';
import { useHintOpen } from '../../hints/hintOpen';
import { getStatus } from '../../profile/statusChoice';
import type { ResponseEvent } from '../responseEventsModel';
import type { AfterInterview } from '../afterInterviewModel';
import type { ApplicationView } from '../../../applications/applicationsApi';
import { withoutEvents } from '../todayModel';
import { useLoad, type Load } from '../useLoad';
import type { TodayDay } from '../useTodayDay';
import { useRoleSkip } from '../useRoleSkip';
import { ErrorCard, LoadingCard } from './cards';
import { LeadCard, NoTasksCard, TodoCard } from './DayCards';
import { DebriefCard, FailedCard, OfferCard } from './NoticeCards';
import { PromptCard } from './PromptCards';
import { SignalCard, StatusToast } from './StatusCards';
import { VacanciesBlock } from './VacanciesBlock';
import { loadWorkingDay, WorkingCards, type WorkingDay } from './WorkingCards';
import { manualRow, offerNotice, promptFor, wideLead, wideRow } from './wideModel';
import './today-wide.css';
import './today-wide-390.css';

export interface WideTodayProps {
  readonly status: CandidateStatusToday;
  readonly today: TodayDay;
  readonly items: readonly ApplicationView[] | null;
  readonly events: readonly ResponseEvent[];
  readonly debrief: AfterInterview | null;
  /** Статус или ответ на вопрос изменились: экран перечитывается. */
  readonly onChanged: () => void;
}

// Обёртка отличает «профессия не названа» от «ещё не читали» после смены статуса на месте.
const readTarget = (signal: AbortSignal) =>
  getStatus(signal).then((state) => ({ value: state.current.targetProfession ?? null }));
const readRoles = () => loadCampaign().then((campaign) => campaign.roles.value);
const skipRead = () => Promise.resolve(null);

function dataOf<T>(load: Load<T>): T | null {
  return load.state === 'ready' ? load.data : null;
}

/** Главное дело, остальные дела и события откликов. */
function DayBlocks({ today, items, events, debrief }: WideTodayProps) {
  const { snapshot } = today;
  const hintOpen = useHintOpen();
  if (!snapshot) {
    return today.failed ? (
      <ErrorCard text="«Сегодня» не загрузилось." onRetry={() => void today.refresh()} />
    ) : (
      <LoadingCard label="Загружаем «Сегодня»" />
    );
  }
  const shown = new Set(events.map((event) => event.id));
  const day = { ...today, snapshot: withoutEvents(snapshot, shown) };
  const [first, ...rest] = day.snapshot.queue;
  const offer = offerNotice(items ?? []);
  const manual = events.filter((event) => !event.failed).map(manualRow);
  const rows = [...rest.map(wideRow), ...manual];
  const noticed = Boolean(debrief || offer || events.some((event) => event.failed));
  return (
    <>
      {events
        .filter((event) => event.failed)
        .map((event) => (
          <FailedCard key={event.id} event={event} />
        ))}
      {debrief ? <DebriefCard data={debrief} next={snapshot.digest.nextInterview} /> : null}
      {offer ? <OfferCard offer={offer} /> : null}
      {first ? <LeadCard lead={wideLead(first)} quiet={Boolean(debrief) || hintOpen} /> : null}
      {!first && !noticed && rows.length === 0 ? <NoTasksCard /> : null}
      <TodoCard rows={rows} today={day} />
    </>
  );
}

/** Читаем только то, о чём спрашивает вопрос этого статуса. */
function usePrompt(status: CandidateStatusToday['status']) {
  const [skipped, skip] = useRoleSkip();
  const asksRoles = status === 'job_search' || status === 'choosing_role';
  const roles = useLoad(useMemo(() => (asksRoles ? readRoles : skipRead), [asksRoles]));
  const switching = status === 'changing_profession';
  const target = useLoad(useMemo(() => (switching ? readTarget : skipRead), [switching]));
  const employed = status === 'working';
  const working = useLoad(useMemo(() => (employed ? loadWorkingDay : skipRead), [employed]));
  const day: WorkingDay | null = dataOf(working);
  const waiting = [roles, target, working].some((read) => read.state === 'loading');
  const read = dataOf(target);
  const kind = promptFor({
    status,
    searchRoles: dataOf(roles),
    // Не прочиталась профессия — вопрос не задаём.
    targetProfession: read ? read.value : '—',
    hasPlan: day ? Boolean(day.workplace || day.goal) : null,
    skipped,
  });
  const plan = day && (day.workplace || day.goal) ? day : null;
  const retry = working.state === 'error' ? working.retry : null;
  return { kind, waiting, skip, plan, retry };
}

/** «Сегодня» на 1440 по макетам today.html (g07, w1–w4, g07z). */
export function WideToday(props: WideTodayProps) {
  const { status } = props;
  const { kind, waiting, skip, plan, retry } = usePrompt(status.status);
  if (waiting) return <LoadingCard label="Загружаем «Сегодня»" />;
  if (retry) return <ErrorCard text="«Сегодня» не загрузилось." onRetry={retry} />;
  if (kind) return <PromptCard kind={kind} onSkip={skip} onDone={props.onChanged} />;
  return (
    <>
      <StatusToast status={status} onChanged={props.onChanged} />
      <SignalCard statusTitle={status.title} />
      {plan ? <WorkingCards day={plan} /> : <DayBlocks {...props} />}
      {plan ? null : <VacanciesBlock />}
    </>
  );
}
