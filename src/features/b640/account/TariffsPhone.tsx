import { useState } from 'react';
import type { CandidateBillingSummary } from '../../shell/candidateBillingApi';
import { ActionDock, Link } from '../kit';
import { isPaidPlan, payUrl, planPrice } from './billingModel';
import { LIVE_CONSULTANT_PRICE, LiveConsultantRequest } from './LiveConsultant';
import { renewNote, TARIFF_GRID, TARIFF_NOTE, tierPrice, type TariffGridTier } from './tariffGrid';
import './tariffs-390.css';

const price = (summary: CandidateBillingSummary, tier: TariffGridTier): string =>
  planPrice(summary, tier.id) ?? tierPrice(tier);

function Pane({
  tier,
  summary,
  currentName,
}: {
  readonly tier: TariffGridTier;
  readonly summary: CandidateBillingSummary;
  readonly currentName: string;
}) {
  const now = tier.id === summary.currentPlan;
  const renew = now ? renewNote(summary) : null;
  return (
    <div role="tabpanel" aria-label={tier.name}>
      {now ? null : <p className="tfm-now">Сейчас у вас {currentName}</p>}
      <div className="tfm-hero">
        <div>
          <span className="tfm-price num">
            {price(summary, tier)}
            <small>в месяц</small>
          </span>
          {now ? <span className="tfm-tag">Ваш тариф</span> : null}
        </div>
        <p>{tier.lead}</p>
      </div>
      <ul className="tfm-grp">
        {tier.rows.map((row) => (
          <li key={row.label}>
            <span className="tfm-t">{row.label}</span>
            <b className={row.none ? 'tfm-v is-no' : 'tfm-v'}>{row.value}</b>
            {row.example ? <span className="tfm-x">{row.example}</span> : null}
          </li>
        ))}
      </ul>
      {renew ? (
        <p className="tfm-note renew">
          {renew} Отключить в <Link to="/app/account/billing">Аккаунте</Link>
        </p>
      ) : null}
    </div>
  );
}

function LiveCard() {
  return (
    <section className="tfm-live" aria-labelledby="tfm-live">
      <h2 id="tfm-live">Живой консультант</h2>
      <LiveConsultantRequest />
      <span className="tfm-rate num">{LIVE_CONSULTANT_PRICE}</span>
    </section>
  );
}

/** t01 на 390 по макету B832 (T1, T2): вкладки тарифов, состав выбранного, кнопка закреплена над меню. */
export function TariffsPhone({ summary }: { readonly summary: CandidateBillingSummary }) {
  const current = Math.max(
    TARIFF_GRID.findIndex((tier) => tier.id === summary.currentPlan),
    0,
  );
  const [shown, setShown] = useState(Math.min(current + 1, TARIFF_GRID.length - 1));
  const tier = TARIFF_GRID[shown];
  const buy = shown > current && isPaidPlan(tier.id);
  return (
    <div className="tfm">
      <div className="tfm-seg" role="tablist" aria-label="Тариф">
        {TARIFF_GRID.map((item, index) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={index === shown}
            className={index === current ? 'is-cur' : undefined}
            onClick={() => setShown(index)}
          >
            {item.name}
          </button>
        ))}
      </div>
      <Pane tier={tier} summary={summary} currentName={TARIFF_GRID[current].name} />
      <p className="tfm-note">{TARIFF_NOTE}</p>
      <LiveCard />
      {buy ? (
        <ActionDock
          primary={
            <Link className="btn is-primary" to={payUrl(tier.id)}>
              Перейти на {tier.name}
            </Link>
          }
        />
      ) : null}
    </div>
  );
}
