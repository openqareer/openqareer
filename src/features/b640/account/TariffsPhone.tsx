import type { CandidateBillingSummary } from '../../shell/candidateBillingApi';
import { ActionDock, Icon, Link } from '../kit';
import { isPaidPlan, payUrl, planPrice } from './billingModel';
import { LIVE_CONSULTANT_PRICE, LiveConsultantRequest } from './LiveConsultant';
import { compareColumns, includedEverywhere } from './tariffCompare';
import { renewNote, TARIFF_GRID, TARIFF_NOTE, tierPrice, type TariffGridTier } from './tariffGrid';
import './tariffs-390.css';

const price = (summary: CandidateBillingSummary, tier: TariffGridTier): string =>
  planPrice(summary, tier.id) ?? tierPrice(tier);

function Compare({ summary }: { readonly summary: CandidateBillingSummary }) {
  const current = (tier: TariffGridTier) => tier.id === summary.currentPlan;
  return (
    <table className="tfm-cmp" aria-label="Сравнение тарифов">
      <thead>
        <tr>
          <td />
          {TARIFF_GRID.map((tier) => (
            <th key={tier.id} scope="col" className={current(tier) ? 'is-cur' : undefined}>
              <b>{tier.name}</b>
              <small className="num">{price(summary, tier)}</small>
              {current(tier) ? <em>ваш</em> : null}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {compareColumns().map((row) => (
          <tr key={row.label}>
            <th scope="row">{row.label}</th>
            {TARIFF_GRID.map((tier, index) => (
              <td
                key={tier.id}
                className={`num${current(tier) ? ' is-cur' : ''}${row.values[index] === 'нет' ? ' is-no' : ''}`}
              >
                {row.values[index]}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Тарифы выше следующего: строками, чтобы закреплённой оставалась одна кнопка. */
function Others({
  tiers,
  summary,
}: {
  readonly tiers: readonly TariffGridTier[];
  readonly summary: CandidateBillingSummary;
}) {
  if (!tiers.length) return null;
  return (
    <ul className="tfm-list">
      {tiers.map((tier) =>
        isPaidPlan(tier.id) ? (
          <li key={tier.id}>
            <Link to={payUrl(tier.id)}>
              <span>
                <b>Перейти на {tier.name}</b>
                <small className="num">{price(summary, tier)} в месяц</small>
              </span>
              <Icon name="right" />
            </Link>
          </li>
        ) : null,
      )}
    </ul>
  );
}

function LiveCard() {
  const [rate, unit] = LIVE_CONSULTANT_PRICE.split(/\sв\s/u);
  return (
    <section className="tfm-card tfm-live" aria-labelledby="tfm-live">
      <h2 id="tfm-live">Живой консультант</h2>
      <div>
        <span className="tfm-price num">
          {rate}
          <small>в {unit}</small>
        </span>
        <LiveConsultantRequest />
      </div>
    </section>
  );
}

/** t01 на 390 по макету g40: таблица сравнения, главная кнопка закреплена над меню. */
export function TariffsPhone({ summary }: { readonly summary: CandidateBillingSummary }) {
  const current = Math.max(
    TARIFF_GRID.findIndex((tier) => tier.id === summary.currentPlan),
    0,
  );
  const [next, ...above] = TARIFF_GRID.slice(current + 1);
  const renew = renewNote(summary);
  return (
    <div className="tfm">
      <h2 className="tfm-lead">
        Сколько откликов на подходящие роли openqareer берёт на себя
      </h2>
      <Compare summary={summary} />
      {renew ? (
        <p className="tfm-note renew">
          {renew} Отключить в <Link to="/app/account/billing">Аккаунте</Link>
        </p>
      ) : null}
      <p className="tfm-note">
        Лимиты — на месяц, подбор на Free обновляется раз в месяц. {TARIFF_NOTE}
      </p>
      <Others tiers={above} summary={summary} />
      <section className="tfm-card" aria-labelledby="tfm-all">
        <h2 id="tfm-all">Входит в любой тариф</h2>
        <ul className="tfm-tags">
          {includedEverywhere().map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </section>
      <LiveCard />
      {next && isPaidPlan(next.id) ? (
        <ActionDock
          primary={
            <Link className="btn is-primary" to={payUrl(next.id)}>
              Перейти на {next.name}
            </Link>
          }
        />
      ) : null}
    </div>
  );
}
