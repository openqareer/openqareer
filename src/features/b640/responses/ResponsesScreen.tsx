import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { listApplicationsPool, type ApplicationView } from '../../applications/applicationsApi';
import { Button, Icon, Link, StatusLine, useIsMobile } from '../kit';
import { useOnReveal } from '../kit/screenActive';
import { buildNodePath } from '../routes';
import { rememberVacancy } from '../shell/vacancyNames';
import { useScreenChrome, useShell } from '../shell/ShellContext';
import { AutomationBar, useAutomationLoad } from './AutomationBar';
import { useResponseMarks } from './data/responseSummaryApi';
import { useManualQueue } from './data/manualQueue';
import { useClosedUnsent } from './data/closedVacancies';
import { useHhChats, type HhChats } from './data/chatForms';
import { useAsync, type AsyncState } from './data/useAsync';
import {
  DEFAULT_SORT,
  STAGE_CHIPS,
  chipCounts,
  filterRows,
  funnelSummary,
  markAuto,
  sortRows,
  type ListedResponse,
  type SortKey,
  type SortState,
  type StageChip,
} from './model/responseList';
import { buildResponseRow, pluralRu } from './model/responseRow';
import { FunnelStrip, RejectionStrip } from './FunnelStrip';
import { ResponseDetail } from './ResponseDetail';
import { ResponsesTable } from './ResponsesTable';
import { EmptyResponsesMobile, OwnResponseLink, OverviewCard } from './MobileList';
import { SortMenu } from './SortMenu';
import { ResponsesTabs } from './ResponsesTabs';
import { RejectionFocus } from './RejectionFocus';

const PAGE_SIZE = 20;

export async function loadResponses(signal: AbortSignal): Promise<readonly ApplicationView[]> {
  return (await listApplicationsPool({}, signal)).items;
}

function nextSort(current: SortState, key: SortKey): SortState {
  if (current.key !== key) return { key, direction: key === 'sent' ? 'desc' : 'asc' };
  return { key, direction: current.direction === 'asc' ? 'desc' : 'asc' };
}

function EmptyResponses({ nodeCode }: { readonly nodeCode: string }) {
  const mobile = useIsMobile();
  if (mobile) return <EmptyResponsesMobile nodeCode={nodeCode} />;
  return (
    <div className="page" data-b640-node={nodeCode} data-b640-section="responses">
      <section className="col vl-empty-wrap" aria-labelledby="oe-title">
        <div className="vl-empty ot-none" role="status">
          <h2 className="vl-empty-t" id="oe-title">
            Откликов пока нет
          </h2>
          <p>Здесь будут все ваши отклики и ответы компаний.</p>
          <div className="actions">
            <Link className="btn is-primary" to={buildNodePath('s07')}>
              <Icon name="search" />
              Подобрать вакансии
            </Link>
          </div>
          <OwnResponseLink manual />
        </div>
      </section>
    </div>
  );
}

interface ListState {
  readonly state: AsyncState<readonly ApplicationView[]>;
  readonly reload: () => void;
  readonly all: readonly ListedResponse[];
  readonly onChanged: (next: ApplicationView) => void;
  readonly chats: HhChats;
}

function useResponsesList(): ListState {
  const { state, reload, setData } = useAsync(loadResponses, 'Отклики не загрузились.');
  const marks = useResponseMarks();
  const manual = useManualQueue();
  const onChanged = useCallback(
    (next: ApplicationView) =>
      setData((items) => items.map((item) => (item.id === next.id ? next : item))),
    [setData],
  );
  const chats = useHhChats(state.data, onChanged);
  const closed = useClosedUnsent(state.data);
  const all = useMemo<readonly ListedResponse[]>(() => {
    const now = new Date();
    const rows = (state.data ?? []).map((application) => ({
      application,
      row: buildResponseRow(application, now, {
        letterApproved: marks.approvedLetters.has(application.id),
        vacancyClosed: closed.has(application.id),
        manual: manual.get(application.id),
        chatForm: chats.forms.get(application.id),
        chat: chats.marks.get(application.id),
      }),
    }));
    return markAuto(rows, marks.auto);
  }, [state.data, marks, manual, closed, chats.forms, chats.marks]);
  useOnReveal(reload);
  // Отклик, открытый из строки, называет вакансию с первого кадра.
  useEffect(() => {
    for (const { application, row } of all) {
      const vacancyId = application.clusterId;
      if (vacancyId) rememberVacancy(application.id, { vacancyId, title: row.role, company: row.company });
    }
  }, [all]);
  return { state, reload, all, onChanged, chats };
}

/** Esc сворачивает раскрытый отклик, если не открыто окно или меню. */
function useEscapeToList(active: boolean, navigate: (path: string) => void): void {
  useEffect(() => {
    if (!active) return undefined;
    function onKey(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('.pf-dialog, [aria-haspopup][aria-expanded="true"], details[open]')) return;
      navigate(buildNodePath('o01'));
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [active, navigate]);
}

function RetryLine({ text, onRetry }: { readonly text: string; readonly onRetry: () => void }) {
  return (
    <StatusLine
      state="err"
      text={text}
      action={
        <Button size="sm" onClick={onRetry}>
          Повторить
        </Button>
      }
    />
  );
}

interface HeadProps {
  readonly titleId: string;
  readonly total: number;
  readonly counts: Record<StageChip, number>;
  readonly chips: readonly StageChip[];
  readonly onChips: (chips: readonly StageChip[]) => void;
  readonly sort: SortState;
  readonly onSort: (sort: SortState) => void;
  /** Первые дни на 390: стадии без откликов не показываются. */
  readonly onlyFilled: boolean;
}

function ListHead(props: HeadProps) {
  const { titleId, total, counts, chips, onChips, sort, onSort, onlyFilled } = props;
  const shownChips = STAGE_CHIPS.filter(
    (chip) => !onlyFilled || chip.id === 'auto' || counts[chip.id] > 0 || chips.includes(chip.id),
  );
  return (
    <div className="list-head ot-head">
      <h2 id={titleId}>{`${total} ${pluralRu(total, ['отклик', 'отклика', 'откликов'])}`}</h2>
      <div className="chips" role="group" aria-label="Стадии">
        {shownChips.map((chip) => {
          const pressed = chips.includes(chip.id);
          return (
            <button
              className="chip"
              type="button"
              key={chip.id}
              aria-pressed={pressed}
              onClick={() => onChips(pressed ? chips.filter((id) => id !== chip.id) : [...chips, chip.id])}
            >
              {chip.id === 'auto' ? chip.label : `${chip.label} · ${counts[chip.id]}`}
            </button>
          );
        })}
      </div>
      <SortMenu sort={sort} onPick={onSort} />
    </div>
  );
}

interface View {
  readonly visible: readonly ListedResponse[];
  readonly total: number;
  readonly left: number;
  readonly limit: number;
  readonly nextId: string | null;
}

/** Что показать: отфильтрованные строки порцией; раскрытый отклик виден всегда. */
function buildView(
  all: readonly ListedResponse[],
  opened: ListedResponse | null,
  chips: readonly StageChip[],
  sort: SortState,
  shown: number,
): View {
  const sorted = sortRows(filterRows(all, chips), sort);
  const openIndex = opened ? sorted.findIndex((item) => item.row.id === opened.row.id) : -1;
  const pinned = opened && openIndex < 0 ? [opened] : [];
  const limit = Math.max(shown, openIndex + 1);
  return {
    visible: [...pinned, ...sorted.slice(0, limit)],
    total: sorted.length,
    left: sorted.length - Math.min(limit, sorted.length),
    limit,
    nextId: opened
      ? null
      : (sorted.find((item) => item.row.action && item.row.yours)?.row.id ?? null),
  };
}

interface RowsProps {
  readonly view: View;
  readonly sort: SortState;
  readonly onSort: (sort: SortState) => void;
  readonly opened: ListedResponse | null;
  readonly onToggle: (id: string) => void;
  readonly onChanged: (next: ApplicationView) => void;
  readonly onShowAll: () => void;
  readonly chats: HhChats;
}

function ListRows(props: RowsProps) {
  const { view, sort, onSort, opened, onToggle, onChanged, onShowAll, chats } = props;
  const mobile = useIsMobile();
  if (view.visible.length === 0) {
    return (
      <div className="ot-none">
        <p className="ls-state" role="status">
          В этих стадиях откликов нет
        </p>
        {mobile ? <Button onClick={onShowAll}>Показать все отклики</Button> : null}
      </div>
    );
  }
  return (
    <ResponsesTable
      items={view.visible}
      sort={sort}
      onSort={(key) => onSort(nextSort(sort, key))}
      openId={opened ? opened.row.id : null}
      nextId={view.nextId}
      onToggle={onToggle}
      detail={
        opened ? (
          <ResponseDetail
            key={opened.row.id}
            item={opened}
            titleId={`otklik-${opened.row.id}-t`}
            onChanged={onChanged}
            chatStamp={chats.marks.get(opened.row.id)?.syncedAt ?? ''}
            onChatSeen={chats.onSeen}
          />
        ) : null
      }
    />
  );
}

function ListStrips({ items }: { readonly items: readonly ListedResponse[] }) {
  return (
    <>
      <FunnelStrip items={items} />
      <RejectionStrip items={items} />
    </>
  );
}

/** Шапка раскрытого отклика; на телефоне над ней остаются вкладки раздела. */
function MobileHead({ opened }: { readonly opened: ListedResponse | null }) {
  const mobile = useIsMobile();
  if (!opened) return null;
  return (
    <>
      {mobile ? <ResponsesTabs /> : null}
      <header className="ot-mhead">
        <h2>{opened.row.role}</h2>
        <p>{opened.row.company}</p>
      </header>
    </>
  );
}

interface BodyProps extends ResponsesScreenProps {
  readonly list: ListState;
  readonly opened: ListedResponse | null;
  readonly automation: ReturnType<typeof useAutomationLoad>;
}

/** Первые дни: ещё нет ни ответов, ни отказов, ни поводов напомнить. */
function isEarly(items: readonly ListedResponse[]): boolean {
  const summary = funnelSummary(items);
  return (
    summary.responded === 0 &&
    summary.remind.length === 0 &&
    items.every((item) => item.application.stage !== 'rejected')
  );
}

/** На 390 раскрытый отклик стоит в списке: подводим к нему экран. */
function useScrollToOpened(openId: string | null, mobile: boolean): void {
  useEffect(() => {
    if (!mobile || !openId) return;
    document
      .querySelector(`tr[data-response-id="${CSS.escape(openId)}"]`)
      ?.scrollIntoView({ block: 'start' });
  }, [openId, mobile]);
}

interface TopProps {
  readonly items: readonly ListedResponse[];
  readonly automation: ReturnType<typeof useAutomationLoad>;
  readonly mobile: boolean;
  readonly opened: boolean;
  readonly where: 'above' | 'below';
}

/** «Автоотклики» и цифры: на 390 в первые дни и у раскрытого отклика под списком (g20), иначе над ним (g20w); на 1440 всегда над ним, раскрытая строка стоит в том же списке (v2). */
function ListTop({ items, automation, mobile, opened, where }: TopProps) {
  const early = mobile && isEarly(items);
  if (where !== (!mobile || (!early && !opened) ? 'above' : 'below')) return null;
  return (
    <>
      {early ? null : <AutomationBar {...automation} />}
      {early ? null : <ListStrips items={items} />}
    </>
  );
}

function pageClass(opened: boolean, early: boolean): string {
  return ['page two', opened ? 'ot-open' : '', early ? 'ot-early' : ''].filter(Boolean).join(' ');
}

function ListBody({ nodeCode, openId, list, opened, automation }: BodyProps) {
  const { navigate } = useShell();
  const mobile = useIsMobile();
  const titleId = useId();
  const [chips, setChips] = useState<readonly StageChip[]>([]);
  const [sort, setSort] = useState<SortState>(DEFAULT_SORT);
  const [shown, setShown] = useState(PAGE_SIZE);
  const view = buildView(list.all, opened, chips, sort, shown);
  const early = mobile && isEarly(list.all);
  useScrollToOpened(openId, mobile);
  const toggle = (id: string) =>
    navigate(id === openId ? buildNodePath('o01') : buildNodePath('o01c', { responseId: id }));
  const pickChips = (next: readonly StageChip[]) => {
    setShown(PAGE_SIZE);
    setChips(next);
  };
  return (
    <div className={pageClass(Boolean(opened), early)} data-b640-node={nodeCode} data-b640-section="responses">
      <MobileHead opened={opened} />
      <section className="col-wide ot-wrap" aria-labelledby={titleId}>
        <ListTop items={list.all} automation={automation} mobile={mobile} opened={Boolean(opened)} where="above" />
        <ListHead
          titleId={titleId}
          total={list.all.length}
          counts={chipCounts(list.all)}
          chips={chips}
          onChips={pickChips}
          sort={sort}
          onSort={setSort}
          onlyFilled={early}
        />
        {list.state.status === 'error' ? (
          <RetryLine text={list.state.error} onRetry={list.reload} />
        ) : null}
        <ListRows
          view={view}
          sort={sort}
          onSort={setSort}
          opened={opened}
          onToggle={toggle}
          onChanged={list.onChanged} chats={list.chats}
          onShowAll={() => pickChips([])}
        />
        <ListFoot view={view} missing={Boolean(openId) && !opened} onMore={() => setShown(view.limit + PAGE_SIZE)} />
        <ListTop items={list.all} automation={automation} mobile={mobile} opened={Boolean(opened)} where="below" />
        {early ? <OverviewCard items={list.all} automation={automation} /> : null}
      </section>
    </div>
  );
}

interface FootProps {
  readonly view: View;
  /** Адрес ведёт на отклик, которого нет. */
  readonly missing: boolean;
  readonly onMore: () => void;
}

function ListFoot({ view, missing, onMore }: FootProps) {
  const mobile = useIsMobile();
  return (
    <>
      {missing ? (
        <StatusLine
          state="err"
          text={mobile ? 'Такого отклика нет. Возможно, его удалили.' : 'Такого отклика нет'}
          action={
            <Link className="btn is-sm" to={buildNodePath('o01')}>
              К откликам
            </Link>
          }
        />
      ) : null}
      {view.left > 0 ? (
        <div className="vl-foot">
          <span className="vl-shown num">{`${view.total - view.left} из ${view.total}`}</span>
          <Button icon="down" onClick={onMore}>
            {`Показать ещё ${Math.min(PAGE_SIZE, view.left)}`}
          </Button>
        </div>
      ) : null}
      <div className="vl-foot ot-own">
        <OwnResponseLink />
      </div>
    </>
  );
}

export interface ResponsesScreenProps {
  /** Код узла: список (o01) или раскрытый отклик (o01c). */
  readonly nodeCode: 'o01' | 'o01c';
  readonly openId: string | null;
}

/** «Отклики»: список (O1) и тот же список с раскрытым откликом (O1c). */
export function ResponsesScreen({ nodeCode, openId }: ResponsesScreenProps) {
  const { navigate, search } = useShell();
  const mobile = useIsMobile();
  const list = useResponsesList();
  const automation = useAutomationLoad();
  const opened = openId ? (list.all.find((item) => item.row.id === openId) ?? null) : null;
  useScreenChrome(
    nodeCode === 'o01c' ? { crumb: opened?.row.company, rootData: { mtight: '1' } } : {},
  );
  useEscapeToList(Boolean(openId), navigate);

  const waitsForBar = automation.state.status === 'loading' && !automation.state.data;
  if (!list.state.data || (waitsForBar && list.all.length > 0)) {
    return (
      <div className="page two" data-b640-node={nodeCode} data-b640-section="responses">
        {list.state.status === 'error' ? (
          <RetryLine text={list.state.error} onRetry={list.reload} />
        ) : (
          <p className="ls-state" role="status">
            Загружаем отклики…
          </p>
        )}
      </div>
    );
  }
  if (list.all.length === 0) return <EmptyResponses nodeCode={nodeCode} />;
  // g22o: отказ, открытый из «Разбора отказов», на 390 — отдельный экран с одним вопросом.
  const fromReview = new URLSearchParams(search).get('from') === 'review';
  if (mobile && fromReview && opened?.application.stage === 'rejected') {
    return <RejectionFocus nodeCode={nodeCode} item={opened} />;
  }
  return <ListBody nodeCode={nodeCode} openId={openId} list={list} opened={opened} automation={automation} />;
}
