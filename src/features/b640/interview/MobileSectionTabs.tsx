import { RESPONSES_TABS } from '../routes/responses';
import { buildNodePath } from '../routes';
import { SecTabs } from '../shell/SecTabs';

/**
 * 390 (макеты B821): над пробным интервью, тренировкой, разбором и условиями оффера стоят те же
 * вкладки «Отклики · Интервью · Офферы», что оболочка рисует над I1 и O6.
 */
export function MobileSectionTabs({ current }: { readonly current: 'i01' | 'o06' }) {
  const tabs = RESPONSES_TABS.tabs.map((tab) => ({
    label: tab.label,
    path: buildNodePath(tab.code, { ...tab.params }),
    current: tab.code === current,
  }));
  return <SecTabs label={RESPONSES_TABS.label} tabs={tabs} />;
}
