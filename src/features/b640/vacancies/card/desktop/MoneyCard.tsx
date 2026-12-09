import { useEffect, useId, useState } from 'react';
import type { MarketSalaryEstimateView } from '../../../../../../shared/marketSalaryEstimate';
import { usePreferredMoneyCurrency } from '../../../account/usePreferredMoneyCurrency';
import { BarPart } from '../../Bar';
import { moneyTip, targetMoneyCurrency } from '../moneyLines';
import { SrcTip } from '../SrcTip';
import type { CardData } from '../useCardData';
import { getVacancyMarket } from './marketApi';
import { moneyModel, type ScaleModel } from './moneyModel';

/** Рынок роли; сбой чтения оставляет оценку из строки подборки, если она есть. */
function useRoleMarket(vacancyId: string): MarketSalaryEstimateView | undefined {
  const [market, setMarket] = useState<MarketSalaryEstimateView>();
  useEffect(() => {
    const controller = new AbortController();
    getVacancyMarket(vacancyId, controller.signal).then(
      (value) => setMarket(value ?? undefined),
      () => undefined,
    );
    return () => controller.abort();
  }, [vacancyId]);
  return market;
}

function Scale({ scale }: { readonly scale: ScaleModel }) {
  const label = [scale.marketKey, scale.vacancy ? 'эта вакансия' : undefined, scale.meKey]
    .filter(Boolean)
    .join(', ');
  return (
    <>
      <div className="vc2-scale" role="img" aria-label={label}>
        {scale.market ? (
          <BarPart className="vc2-mkt" start={scale.market.left} size={scale.market.width} />
        ) : null}
        {scale.vacancy ? (
          <BarPart className="vc2-vac" start={scale.vacancy.left} size={scale.vacancy.width} />
        ) : null}
        {scale.me !== undefined ? <BarPart className="vc2-me" start={scale.me} /> : null}
      </div>
      <div className="vc2-leg">
        <span>{scale.minLabel}</span>
        <span>{scale.maxLabel}</span>
      </div>
      <ul className="vc2-key">
        {scale.marketKey ? (
          <li>
            <i className="is-mkt" />
            {scale.marketKey}
          </li>
        ) : null}
        {scale.vacancy ? (
          <li>
            <i className="is-vac" />
            Эта вакансия
          </li>
        ) : null}
        {scale.meKey ? (
          <li>
            <i className="is-me" />
            {scale.meKey}
          </li>
        ) : null}
      </ul>
    </>
  );
}

export interface MoneyCardProps {
  readonly vacancyId: string;
  readonly item: NonNullable<CardData['item']>;
  readonly data: CardData;
}

/** Деньги вакансии с рынком роли: одна модель для шапки на телефоне и карточки «Деньги». */
export function useCardMoney({ vacancyId, item, data }: MoneyCardProps) {
  const own = item.explanation.marketSalary;
  const market = useRoleMarket(vacancyId) ?? own;
  const currency = targetMoneyCurrency(usePreferredMoneyCurrency(), data.campaign?.salaryCurrency);
  const model = moneyModel({
    item,
    market,
    rates: data.rates,
    currency,
    expectation: data.expectation,
  });
  const withMarket = { ...item, explanation: { ...item.explanation, marketSalary: market } };
  return { model, tip: moneyTip(withMarket, data.expectation) };
}

/** «Деньги»: сумма, пересчёт, шкала «рынок — вакансия — ожидания» и сколько просить. */
export function MoneyCard({ model, tip }: ReturnType<typeof useCardMoney>) {
  const titleId = useId();
  if (!model) return null;
  return (
    <section className="vc2-card vc2-money" aria-labelledby={titleId}>
      <h2 id={titleId}>{model.big}</h2>
      <p className="vc2-sub">{model.sub}</p>
      <span className="vc2-tip">
        <SrcTip label="Откуда это число" text={tip} />
      </span>
      {model.converted ? <p className="vc2-sub vc2-conv">{model.converted}</p> : null}
      {model.scale ? <Scale scale={model.scale} /> : null}
      {model.advice ? <p className="vc2-ask-from">{model.advice}</p> : null}
    </section>
  );
}
