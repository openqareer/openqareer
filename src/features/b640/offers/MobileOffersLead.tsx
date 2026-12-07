import { useState } from 'react';
import type { CurrencyRates } from '../../../../shared/currencyRates';
import { LiveConsultantRequest, LIVE_CONSULTANT_PRICE } from '../account/LiveConsultant';
import { Icon, Link } from '../kit';
import { buildNodePath } from '../routes';
import { CurrencySwitch } from './CurrencySwitch';
import type { OffersData } from './data/offersApi';
import { OfferDecision } from './OfferDecision';
import {
  compareLine,
  conditionRows,
  leadTitle,
  payText,
  type CurrencyChoice,
  type OfferCard,
} from './model/offerModel';

function OfferTerms(props: {
  readonly card: OfferCard;
  readonly conditions: readonly { readonly label: string; readonly value: string }[];
  readonly choice: CurrencyChoice;
  readonly rates: CurrencyRates | null;
}) {
  const { card } = props;
  const pay = payText(card, props.choice, props.rates);
  return (
    <section className="of-m" data-col={card.company} aria-label={card.company}>
      <h3>
        {card.company}
        {card.title ? <small>{card.title}</small> : null}
      </h3>
      <dl>
        <dt>Оклад</dt>
        <dd>
          {pay.text}
          {pay.needsTax ? (
            <Link className="of-tax" to={buildNodePath('o06a', { offerId: card.applicationId })}>
              Указать налог
            </Link>
          ) : null}
        </dd>
        {props.conditions.map((row) => (
          <div className="of-m-row" key={row.label}>
            <dt>{row.label}</dt>
            <dd>{row.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** O6 на 390 (макеты g25, g25d): оффер за оффером, а не таблица; решение у каждого своё. */
export function MobileOffersLead({ data }: { readonly data: OffersData }) {
  const { cards, rates, floor } = data;
  const [choice, setChoice] = useState<CurrencyChoice>('RUB');
  const rows = conditionRows(cards);
  const single = cards.length === 1;
  return (
    <>
      <section className="lead col-wide" aria-labelledby="of-title">
        <h2 className="lead-title is-long" id="of-title">
          {leadTitle(cards, floor, rates)}
        </h2>
        {single ? null : <p className="cmp-line num">{compareLine(cards, choice, rates)}</p>}
        <div className="actions">
          <Link className="btn is-primary" to={buildNodePath('k01')}>
            <Icon name="chat" />
            Подготовить встречное
          </Link>
        </div>
        <CurrencySwitch value={choice} rates={rates} onChange={setChoice} />
        {rates ? null : (
          <p className="of-hint">Курса ЦБ нет. Суммы показаны в исходной валюте, без «≈».</p>
        )}
        {cards.map((card, index) => (
          <div className="of-m-card" key={card.applicationId}>
            <OfferTerms
              card={card}
              choice={choice}
              rates={rates}
              conditions={rows.map((row) => ({ label: row.label, value: row.cells[index] ?? '' }))}
            />
            {single ? null : <OfferDecision card={card} />}
          </div>
        ))}
      </section>
      {single && cards[0] ? (
        <section className="mod of-decide">
          <OfferDecision card={cards[0]} />
        </section>
      ) : null}
      <section className="mod of-cons">
        <p>
          <b>Разобрать торг с живым консультантом</b>
          <span className="num">{LIVE_CONSULTANT_PRICE}</span>
        </p>
        <LiveConsultantRequest />
      </section>
    </>
  );
}
