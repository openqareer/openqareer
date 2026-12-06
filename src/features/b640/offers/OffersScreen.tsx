import { useCallback, useState } from 'react';
import type { CurrencyRates } from '../../../../shared/currencyRates';
import { LiveConsultantRequest, LIVE_CONSULTANT_PRICE } from '../account/LiveConsultant';
import { Button, Icon, InfoTip, Link, StatusLine } from '../kit';
import { useAsync } from '../responses/data/useAsync';
import { buildNodePath } from '../routes';
import { useNarrowScreen } from '../career/useNarrowScreen';
import { useScreenChrome } from '../shell/ShellContext';
import { loadOffers, type OffersData } from './data/offersApi';
import { CurrencySwitch } from './CurrencySwitch';
import { MobileOffersLead } from './MobileOffersLead';
import { OfferDecisions } from './OfferDecision';
import {
  compareLine,
  conditionRows,
  leadTitle,
  payText,
  type CurrencyChoice,
  type OfferCard,
} from './model/offerModel';

export const NEW_OFFER_ID = 'new';

function PayCell(props: {
  readonly card: OfferCard;
  readonly choice: CurrencyChoice;
  readonly rates: CurrencyRates | null;
}) {
  const pay = payText(props.card, props.choice, props.rates);
  return (
    <td data-col={props.card.company}>
      {pay.text}
      {pay.needsTax ? (
        <>
          {' · '}
          <Link
            className="row-act"
            to={buildNodePath('o06a', { offerId: props.card.applicationId })}
          >
            Указать налог — пересчитаем на руки
          </Link>
        </>
      ) : null}
    </td>
  );
}

function CompareTable(props: { readonly data: OffersData; readonly choice: CurrencyChoice }) {
  const { cards, rates } = props.data;
  return (
    <table className={cards.length === 2 ? 'cmp two' : 'cmp'}>
      <thead>
        <tr>
          <th scope="col">
            <span className="vh">Условие</span>
          </th>
          {cards.map((card) => (
            <th scope="col" key={card.applicationId}>
              {card.company}
              {card.title ? <small>{card.title}</small> : null}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        <tr>
          <th scope="row">Оклад на руки</th>
          {cards.map((card) => (
            <PayCell key={card.applicationId} card={card} choice={props.choice} rates={rates} />
          ))}
        </tr>
        {conditionRows(cards).map((row) => (
          <tr key={row.label}>
            <th scope="row">{row.label}</th>
            {row.cells.map((cell, index) => (
              <td key={cards[index].applicationId} data-col={cards[index].company}>
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const EMPTY_HINT =
  'Оффер из отклика появится, когда вы отметите ответ работодателя. Другой оффер добавьте вручную или вставьте текст письма.';

function OffersEmpty() {
  const narrow = useNarrowScreen();
  return (
    <section className="lead col-wide" aria-labelledby="of-title">
      <div className="lead-head">
        <h2 className="lead-title is-long" id="of-title">
          Офферов пока нет
        </h2>
        {narrow ? null : (
          <InfoTip
            label="Откуда берутся офферы"
            text="Оффер из отклика появится сам, когда вы отметите ответ работодателя. Пришёл вне откликов — добавьте вручную или вставьте текст письма: поля заполним, вы проверите."
          />
        )}
      </div>
      {narrow ? <p className="of-hint">{EMPTY_HINT}</p> : null}
      <div className="actions">
        <Link className="btn is-primary" to={buildNodePath('o06a', { offerId: NEW_OFFER_ID })}>
          <Icon name="plus" />
          Добавить оффер
        </Link>
      </div>
    </section>
  );
}

function OffersLead({ data }: { readonly data: OffersData }) {
  const [choice, setChoice] = useState<CurrencyChoice>('RUB');
  return (
    <section className="lead col-wide" aria-labelledby="of-title">
      <h2 className="lead-title is-long" id="of-title">
        {leadTitle(data.cards, data.floor, data.rates)}
      </h2>
      <div className="actions">
        <Link className="btn is-primary" to={buildNodePath('k01')}>
          <Icon name="chat" />
          Подготовить встречное
        </Link>
      </div>
      <p className="only-mob cmp-line num">{compareLine(data.cards, choice, data.rates)}</p>
      <details className="more-n m-fold cmp-fold">
        <summary>
          <Icon name="down" />
          Все 6 условий рядом
        </summary>
        <CurrencySwitch value={choice} rates={data.rates} onChange={setChoice} />
        <CompareTable data={data} choice={choice} />
      </details>
      <OfferDecisions cards={data.cards} />
      <div className="cons-line">
        <span>
          Разобрать торг с живым консультантом ·{' '}
          <b className="num">{LIVE_CONSULTANT_PRICE.replace(/ /g, '\u00a0')}</b>
        </span>
        <LiveConsultantRequest />
      </div>
    </section>
  );
}

let savedFlash = false;

/** O6a отмечает сохранение перед переходом; O6 показывает строку один раз (состояние A o06c). */
export function flashOfferSaved(): void {
  savedFlash = true;
}

function takeSavedFlash(): boolean {
  const saved = savedFlash;
  savedFlash = false;
  return saved;
}

/** «Офферы» (O6): сравнение, решение по ближайшему сроку, торг; без офферов — O6b. */
export function OffersScreen() {
  const load = useCallback((signal: AbortSignal) => loadOffers(signal), []);
  const { state, reload } = useAsync(load, 'Офферы не загрузились.');
  const [saved] = useState(takeSavedFlash);
  const empty = state.status === 'ready' && state.data.cards.length === 0;
  const narrow = useNarrowScreen();
  // Макеты: o06/o06a — плотные мобильные отступы, пустое «Офферов пока нет» (o06b) — обычные.
  useScreenChrome({ rootData: empty ? {} : { mtight: '1' } });
  return (
    <div className="page two" data-b640-node="o06" data-b640-section="offers">
      {saved ? (
        <div className="col-wide">
          <StatusLine state="ok" text="Условия сохранены" />
        </div>
      ) : null}
      {state.status === 'ready' ? (
        state.data.cards.length === 0 ? (
          <OffersEmpty />
        ) : narrow ? (
          <MobileOffersLead data={state.data} />
        ) : (
          <OffersLead data={state.data} />
        )
      ) : state.status === 'error' ? (
        <StatusLine
          state="err"
          text={state.error}
          action={
            <Button size="sm" onClick={reload}>
              Повторить
            </Button>
          }
        />
      ) : (
        <p className="ls-state" role="status">
          Загружаем офферы…
        </p>
      )}
    </div>
  );
}
