import { buildNodePath } from '../routes';
import { RESPONSES_TABS } from '../routes/responses';
import { SecTabs } from '../shell/SecTabs';
import { useResponsesTabCounts, withTabCounts } from '../shell/useResponsesTabCounts';

/**
 * 390 (макеты responses): над раскрытым откликом и «Причиной отказа» остаются вкладки раздела,
 * которые над списком рисует оболочка. Рисовать только на телефоне.
 */
export function ResponsesTabs() {
  const counts = useResponsesTabCounts(true);
  const tabs = withTabCounts(RESPONSES_TABS.tabs, counts).map((tab) => ({
    label: tab.label,
    count: tab.count,
    path: buildNodePath(tab.code, { ...tab.params }),
    current: tab.code === 'o01',
  }));
  return <SecTabs label={RESPONSES_TABS.label} tabs={tabs} />;
}
