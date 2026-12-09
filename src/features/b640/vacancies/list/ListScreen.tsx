import { useEffect, useState } from 'react';
import { linkedRole } from '../../career/careerPaths';
import { roleLabel } from '../../career/roleLabel';
import { buildNodePath } from '../../routes';
import { useShell } from '../../shell/ShellContext';
import { poolFilterQuery } from '../b640Api';
import { useNarrowScreen } from '../../career/useNarrowScreen';
import { PhoneSortRow } from './PhoneSortRow';
import { vacancyFitMark } from '../../../vacancies/vacancyFitModel';
import { vacanciesWord } from '../format';
import { useVacancyLinks, type VacancyLinks } from '../vacancyLinks';
import { FilterSheet } from './FilterSheet';
import { HiddenRows } from './HiddenRows';
import { FiltersBar } from './FiltersBar';
import { withoutKind, type BlockerKind } from './filterModel';
import { withRoleLabels } from './filterOptions';
import { CountTitle, EmptyByFilters, GapStrip, LoadErrors, LoadingLine, MoreFoot, SortError } from './ListParts';
import { EmptyByCondition, useRelocationCondition } from './relocationCondition';
import { RoleLimitLine } from './RoleLimitLine';
import { SkillLine } from './SkillLine';
import { TableBlock } from './TableBlock';
import { OwnAddButton, OwnVacancyPanel } from './OwnVacancyPanel';
import { OwnRows } from './OwnRows';
import { TriagePanel } from './TriagePanel';
import { ReviewButton, useReviewDeepLink } from './TriageParts';
import type { RowEnv, RowPick } from './VacancyRow';
import type { MatchedVacancyItem } from '../../../coach/cabinetTypes';
import { useHiddenSection, type HiddenSection } from './useHiddenSection';
import { useRowInteractions, type RowInteractions } from './useRowInteractions';
import { usePoolRetry } from './usePoolRetry';
import { useOwnSection, type OwnSection } from './useOwnSection';
import { useTriage, type Triage } from './useTriage';
import { isNarrowed, useVacancyList, type VacancyList } from './useVacancyList';
import { useWideList } from './useWideList';
import { joinRoles } from './wideModel';
import { AllVacancies, NoExperienceCard, RolesHead, WideFoot, WideHidden } from './WideParts';

/** Профиль пуст: у каждой загруженной вакансии процента нет из-за отсутствия опыта. */
function profileIsEmpty(list: VacancyList): boolean {
  const items = list.pool.matched;
  return (
    items.length > 0 &&
    items.every((item) => {
      const mark = vacancyFitMark(item.explanation.fitView);
      return mark.kind === 'none' && mark.caption === 'нет профиля';
    })
  );
}

function filterProps(list: VacancyList, section: HiddenSection) {
  return {
    showHidden: section.show,
    onShowHidden: section.setShow,
    filters: list.filters,
    options: withRoleLabels(list.options, list.pool.campaign?.titlesRu),
    roleTitlesRu: list.pool.campaign?.titlesRu,
    currency: list.currency,
    onChange: list.setFilters,
    onCurrency: list.setCurrency,
  };
}

function EmptyList({ list, onDropCondition }: { list: VacancyList; onDropCondition: (() => void) | undefined }) {
  const wide = useWideList();
  // Роли подставляет сам список: без других фильтров причину называет условие профиля.
  if (onDropCondition && list.blockers.every((blocker) => blocker.kind === 'roles')) {
    return <EmptyByCondition wide={wide} onDrop={onDropCondition} />;
  }
  if (list.blockers.length === 0 && wide) {
    return (
      <div className="vw-card vw-state" role="status">
        <b>Подходящих вакансий пока нет</b>
        <p>Напишем, когда появятся новые.</p>
      </div>
    );
  }
  if (list.blockers.length === 0) {
    return (
      <p className="st-var-line" role="status">
        <span>Подходящих вакансий пока нет</span>
      </p>
    );
  }
  return <EmptyByFilters blockers={list.blockers} onRemove={(kind) => list.setFilters(withoutKind(list.filters, kind as BlockerKind))} onReset={list.resetFilters} onDropCondition={onDropCondition} />;
}

/** Флажок и причина строки, которую режим «Помочь выбрать» предлагает скрыть. */
function pickOf(triage: Triage, item: MatchedVacancyItem): RowPick | undefined {
  const id = item.cluster.id;
  const row = triage.rowFor(id);
  if (row?.verdict !== 'hide') return undefined;
  return {
    checked: triage.isPicked(id),
    reason: row.reasonLabel ?? '',
    onToggle: () => triage.toggle(id),
  };
}

interface ListTableProps {
  list: VacancyList;
  rows: RowInteractions;
  section: HiddenSection;
  env: RowEnv;
  links: VacancyLinks;
  triage: Triage;
  own: OwnSection;
}

function ListTable({ list, rows, section, env, links, triage, own }: ListTableProps) {
  const wide = useWideList();
  if (list.all.length === 0 && own.items.length === 0 && !section.show && !list.server.active) return null;
  const { status, retry } = list.server;
  const currency = { value: list.currency, onChange: list.setCurrency };
  const hidden =
    section.show && !wide ? (
      <HiddenRows hidden={section.hidden} env={env} openId={rows.openId} menuId={section.menuId} onToggleOpen={rows.toggleOpen} onMenu={section.setMenuId} onUnhide={section.unhide} />
    ) : undefined;
  return (
    <>
      <TableBlock
        items={list.visible}
        env={env}
        sort={list.sort}
        onSort={list.toggleSort}
        links={links}
        rows={rows}
        rates={list.rates}
        hidden={hidden}
        own={<OwnRows items={own.items} money={env} onRemove={own.removeWithToast} />}
        pickFor={(item) => pickOf(triage, item)}
        collapsed={triage.active || profileIsEmpty(list)}
        currency={currency}
      />
      {status === 'loading' || (list.hunting && status !== 'failed') ? <LoadingLine text={list.hunting ? undefined : 'Сортируем подборку…'} /> : null}
      {status === 'failed' ? <SortError onRetry={retry} /> : null}
      {status === 'loading' || status === 'failed' || list.hunting ? null : wide ? (
        <WideFoot total={list.more.total} shown={list.more.shown} own={own.items.length} onMore={list.showMore} />
      ) : (
        <MoreFoot total={list.more.total} shown={list.more.shown} onMore={list.showMore} />
      )}
    </>
  );
}

/** «Вакансии по роли» (g05): переход ко всей подборке, в том числе когда по роли пусто. */
function ToAll({ list }: { list: VacancyList }) {
  const { navigate } = useShell();
  return (
    <AllVacancies
      onClick={() => {
        list.resetFilters();
        navigate(buildNodePath('s07'));
      }}
    />
  );
}

/** v06p: по фильтрам пусто — «Помочь выбрать» снимает их и разбирает подборку, как только она есть. */
function useReviewStart(list: VacancyList, start: () => void): () => void {
  const [pending, setPending] = useState(false);
  const filled = list.all.length > 0;
  useEffect(() => {
    if (!pending || !filled) return;
    setPending(false);
    start();
  }, [pending, filled, start]);
  return () => {
    if (filled) return start();
    setPending(true);
    list.resetFilters();
  };
}

/** Строка счётчика: число вакансий слева, «Проверить свою вакансию» и «Помочь выбрать» справа. */
function CountBar({ list, hideCount, triage, own }: { list: VacancyList; hideCount: boolean; triage: Triage; own: OwnSection }) {
  const phone = useNarrowScreen();
  const start = useReviewStart(list, triage.start);
  const wide = useWideList();
  const titlesRu = list.pool.campaign?.titlesRu;
  const roles = joinRoles(list.filters.roles.map((id) => roleLabel(id, titlesRu ?? {})));
  const review = list.all.length > 0 || triage.active || list.blockers.length > 0 ? <ReviewButton active={triage.active} onClick={triage.active ? triage.cancel : start} /> : null;
  const add = <OwnAddButton open={own.panelOpen} onClick={own.togglePanel} />;
  return (
      <div className="vl-top vl-countbar">
        {hideCount || !list.countKnown ? null : <CountTitle count={list.count} word={vacanciesWord(list.count)} tip={!wide && !phone} />}
        {wide && roles && list.countKnown && !hideCount ? <span className="vw-roles">{roles}</span> : null}
        {phone ? (
          // Каждое действие в своём пункте: в одном пункте ленты — одна кнопка (гейт макетов).
          <ul className="va-lact vl-acts">
            <li>{add}</li>
            {review ? <li>{review}</li> : null}
          </ul>
        ) : (
          <div className="va-lact vl-acts">
            {wide ? review : add}
            {wide ? add : review}
          </div>
        )}
      </div>
  );
}

function OwnPanel({ own }: { own: OwnSection }) {
  return own.panelOpen ? <OwnVacancyPanel status={own.status} onAdd={own.add} onClose={own.closePanel} onEdit={own.resetStatus} /> : null;
}

/** Разбор «Помочь выбрать» по той же выборке, что число в шапке. */
function useListTriage(list: VacancyList, rows: RowInteractions): Triage {
  // Всю подборку по фильтрам сервер разбирает сам; с фильтрами, которых он не знает, — показанные строки.
  const triageQuery = isNarrowed(list.filters) ? null : poolFilterQuery(list.filters.roles);
  const triage = useTriage(list.all, rows.hideMany, {
    query: triageQuery,
    expected: list.count,
    ready: list.rolesReady,
    failed: list.pool.failed,
    retry: list.pool.refresh,
  });
  // Итог «скрывать нечего» живёт до следующего действия со списком: фильтры, сортировка, скрытие.
  const { clearResult, start } = triage;
  const listAction = `${JSON.stringify(list.filters)}|${JSON.stringify(list.sort)}|${rows.hiddenIds.size}`;
  useEffect(() => clearResult(), [listAction, clearResult]);
  useReviewDeepLink(list.all.length, start);
  return triage;
}

interface ListSheetProps {
  list: VacancyList;
  section: HiddenSection;
  shown: number | null;
  hiddenMuted: boolean;
  onMuteHidden: (muted: boolean) => void;
}

function ListSheet({ list, section, shown, hiddenMuted, onMuteHidden }: ListSheetProps) {
  return (
    <FilterSheet
      {...filterProps(list, section)}
      open={list.sheetOpen}
      shown={shown}
      sort={list.sort}
      onSetSort={list.setSort}
      loaded={{ items: list.loaded, complete: list.pool.complete }}
      hiddenMuted={hiddenMuted}
      onMuteHidden={onMuteHidden}
      onSort={list.toggleSort}
      onClose={() => list.setSheetOpen(false)}
      onReset={list.resetFilters}
    />
  );
}

type ListControlsProps = { list: VacancyList; section: HiddenSection; shown: number | null; hideCount: boolean; triage: Triage; own: OwnSection; linked: boolean; onDropRelocationHelp: (() => void) | undefined };

/** Счётчик с действиями и строка фильтров. */
function ListControls({ list, section, shown, hideCount, triage, own, linked, onDropRelocationHelp }: ListControlsProps) {
  const wide = useWideList();
  const phone = useNarrowScreen();
  const count = linked ? null : <CountBar list={list} hideCount={hideCount} triage={triage} own={own} />;
  const panel = linked ? null : <OwnPanel own={own} />;
  return (
    <>
      {wide || phone ? null : count}
      {wide || phone ? null : panel}
      <FiltersBar
        tail={count}
        linked={linked}
        onDropRelocationHelp={onDropRelocationHelp}
        {...filterProps(list, section)}
        openKind={list.openKind}
        sheetOpen={list.sheetOpen}
        shown={shown}
        onOpenKind={list.setOpenKind}
        onOpenSheet={() => list.setSheetOpen(true)}
        onReset={list.resetFilters}
      />
      {phone ? panel : null}
      {phone ? <PhoneSortRow sort={list.sort} onSetSort={list.setSort} currency={list.currency} onCurrency={list.setCurrency} /> : null}
      {wide && !linked ? count : null}
      {wide && !linked ? panel : null}
      {linked && !hideCount && list.countKnown ? <CountTitle count={list.count} word={vacanciesWord(list.count)} tip={false} /> : null}
    </>
  );
}

/** Узел s07: подборка вакансий с фильтрами, сортировкой и порциями по 20. */
export function ListScreen() {
  const links = useVacancyLinks();
  const rows = useRowInteractions(links);
  const list = useVacancyList(links, rows.hiddenIds);
  const { pool } = list;
  const section = useHiddenSection(rows, pool.refresh);
  const triage = useListTriage(list, rows);
  const retrying = usePoolRetry(pool);
  const serverBusy = list.server.active && list.server.status !== 'ready';
  const searching = serverBusy || (list.hunting && list.server.status !== 'failed');
  const empty = pool.matched.length === 0;
  // Числа и список появляются с первой прочитанной порцией: «0 вакансий» на время чтения не пишем.
  const unread = empty && (pool.loading || retrying || pool.failed);
  const strip = list.noRole ? 'role' : profileIsEmpty(list) ? 'profile' : null;
  const own = useOwnSection();
  const dropCondition = useRelocationCondition(() => {
    pool.refresh?.();
    list.server.restart?.();
  });
  const wide = useWideList();
  const { search } = useShell();
  const [hiddenMuted, setHiddenMuted] = useState(false);
  const linked = wide && linkedRole(search) !== null;
  const noExperience = wide && strip === 'profile';
  const titlesRu = pool.campaign?.titlesRu;
  const env = { currency: list.currency, rates: list.rates, noRole: list.noRole };
  const shownCount = list.countKnown ? list.count : null;
  return (
    <div className="page" data-b640-node="s07" data-b640-section="vacancies">
      {linked ? <RolesHead title={joinRoles(list.filters.roles.map((id) => roleLabel(id, titlesRu ?? {})))} /> : null}
      {noExperience ? <NoExperienceCard count={shownCount} onFilter={() => list.setSheetOpen(true)} onDropRelocationHelp={dropCondition} /> : null}
      {strip && !noExperience ? <GapStrip kind={strip} /> : null}
      <section className={`col vl vt-wrap${strip || triage.active ? ' is-v6' : ''}${triage.active ? ' is-triage' : ''}`} aria-labelledby="list-title">
        {noExperience ? null : <ListControls list={list} section={section} shown={shownCount} hideCount={unread} triage={triage} own={own} linked={linked} onDropRelocationHelp={dropCondition} />}
        <RoleLimitLine />
        <SkillLine roles={pool.campaign?.roles.value ?? []} ready={!pool.loading} />
        <TriagePanel triage={triage} />
        <LoadErrors pool={pool} links={links} poolFailed={pool.failed && !retrying} />
        {empty && (pool.loading || retrying) ? <LoadingLine /> : null}
        {!unread && list.all.length === 0 && !searching ? <EmptyList list={list} onDropCondition={dropCondition} /> : null}
        <ListTable list={list} rows={rows} section={section} env={env} links={links} triage={triage} own={own} />
        {linked && !unread ? <ToAll list={list} /> : null}
        {wide && !linked && !noExperience && !hiddenMuted ? <WideHidden hidden={section.hidden} env={env} onUnhide={section.unhide} /> : null}
      </section>
      <ListSheet list={list} section={section} shown={shownCount} hiddenMuted={hiddenMuted} onMuteHidden={setHiddenMuted} />
    </div>
  );
}
