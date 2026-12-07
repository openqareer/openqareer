import { Icon, Link } from '../../../kit';
import { buildNodePath, matchNode } from '../../../routes';
import { backLabel } from '../../../shell/navigation';
import { useShell } from '../../../shell/ShellContext';

/**
 * Единственный путь назад на карточке (крошка оболочки скрыта): туда, откуда пришли, с теми же
 * фильтрами (B798). Из подборки и по прямой ссылке — «Все вакансии», как в макете.
 */
export function BackLink() {
  const { journey } = useShell();
  const source = journey?.trail?.at(-1);
  const list = buildNodePath('s07');
  const fromList = !source || matchNode(source.path)?.node.code === 's07';
  return (
    <Link className="vc2-crumb" to={source?.path ?? list}>
      <Icon name="left" />
      {fromList ? 'Все вакансии' : backLabel(source.label)}
    </Link>
  );
}
