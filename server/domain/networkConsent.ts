import type { SqliteCapabilityConsentStore } from '../auth/capabilityConsentStore';

/** C9: что два согласия «Аккаунт › Данные» разрешают делать с кругом знакомых. */
export type NetworkConsents = Pick<
  SqliteCapabilityConsentStore,
  'isOptedOut' | 'optedOutCandidates'
>;

/** «Связи для рекомендаций»: показывать кандидату его знакомых и пути через них. */
export function referralsAllowed(store: NetworkConsents | undefined, candidateId: string): boolean {
  return !store?.isOptedOut(candidateId, 'connection_referrals');
}

/** Кого не предлагать другим посредником: отозвал «Посредника» или сами связи. */
export function hiddenBrokers(store: NetworkConsents | undefined): readonly string[] {
  return store?.optedOutCandidates(['connection_referrals', 'intro_broker']) ?? [];
}
