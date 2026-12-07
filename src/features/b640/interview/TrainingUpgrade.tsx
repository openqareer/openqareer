import type { TariffQuotaPlanId } from '../../tariffs/tariffQuotaApi';
import { payUrl, TARIFF_TIERS } from '../account/billingModel';
import { Icon, Link } from '../kit';
import { useNarrowScreen } from '../career/useNarrowScreen';
import './states-390.css';

/** t04: пробных интервью на тарифе нет или они закончились — переход на тариф, где они есть. */
export function TrainingUpgrade({ planId }: { readonly planId: TariffQuotaPlanId }) {
  const tier = TARIFF_TIERS.find((item) => item.id === planId);
  const narrow = useNarrowScreen();
  if (!tier || tier.id === 'free') return null;
  return (
    <section className="pm-block" aria-label="Пробные интервью">
      <div className="pm-hint">
        <span>
          Пробные интервью {narrow ? 'с' : '— с'} {tier.name} ·{' '}
          <b className="num">{tier.interviews}</b> в месяц
        </span>
        <div className="actions">
          <Link className={narrow ? 'btn' : 'btn is-primary'} to={payUrl(tier.id)}>
            {narrow ? null : <Icon name="wallet" />}
            Перейти на {tier.name}
          </Link>
        </div>
      </div>
    </section>
  );
}
