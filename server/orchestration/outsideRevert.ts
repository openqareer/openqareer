import type { CandidateStore } from '../data/candidateStore';
import type { ProfileChangeEntry } from '../data/sqliteProfileChangeLogRepository';

/**
 * «Отменить» из «Истории» для правок вне профиля (статус, доход, фото). Каждый
 * раздел сам знает, где лежит значение и можно ли вернуть прежнее.
 */
export interface OutsideRevert {
  canRevert(candidateId: string, entry: ProfileChangeEntry): boolean;
  revert(candidateId: string, entry: ProfileChangeEntry): void;
  /** «Вернуть» отменённую правку; без этих методов раздел её не предлагает. */
  canReapply?(candidateId: string, entry: ProfileChangeEntry): boolean;
  reapply?(candidateId: string, entry: ProfileChangeEntry): void;
}

/** Сколько последних правок смотрим в поисках более свежей. */
const RECENT_CHANGES = 500;

const registry = new WeakMap<CandidateStore, Map<string, OutsideRevert>>();

export function registerOutsideRevert(
  store: CandidateStore,
  section: string,
  handler: OutsideRevert,
): void {
  const sections = registry.get(store) ?? new Map<string, OutsideRevert>();
  registry.set(store, sections.set(section, handler));
}

export function outsideRevertFor(
  store: CandidateStore,
  section: string,
): OutsideRevert | undefined {
  return registry.get(store)?.get(section);
}

/** Правка — последняя действующая в своём месте: отменённые не считаются. */
export function isLatestChange(
  log: CandidateStore['profileChangeLog'],
  candidateId: string,
  entry: ProfileChangeEntry,
  samePlace: (other: ProfileChangeEntry) => boolean,
): boolean {
  const { entries } = log.list(candidateId, 0, RECENT_CHANGES);
  const latest = entries.find(
    (other) => other.section === entry.section && !other.revertedAt && samePlace(other),
  );
  return latest?.id === entry.id;
}
