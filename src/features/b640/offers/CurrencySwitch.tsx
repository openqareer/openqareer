import { useId } from 'react';
import type { CurrencyRates } from '../../../../shared/currencyRates';
import { useNarrowScreen } from '../career/useNarrowScreen';
import { InfoTip } from '../kit';
import { formatDay, type CurrencyChoice } from './model/offerModel';

const CURRENCIES: readonly {
  readonly value: CurrencyChoice;
  readonly label: string;
  readonly name?: string;
}[] = [
  { value: 'RUB', label: '₽', name: 'рубли' },
  { value: 'USD', label: '$', name: 'доллары' },
  { value: 'EUR', label: '€', name: 'евро' },
  { value: 'ORIG', label: 'Как в вакансии' },
];

function rateNumber(value: number): string {
  return new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 }).format(value);
}

function ratesTip(rates: CurrencyRates | null): string {
  const usd = rates?.rubPerUnit.USD;
  const eur = rates?.rubPerUnit.EUR;
  if (!rates || !usd || !eur) return 'Курса ЦБ пока нет — суммы показаны как в вакансии, без «≈».';
  return `Пересчёт по курсу ЦБ на ${formatDay(rates.date) ?? rates.date}: 1 $ = ${rateNumber(usd)} ₽, 1 € = ${rateNumber(eur)} ₽. Нет курса — исходная сумма без «≈».`;
}

export function CurrencySwitch(props: {
  readonly value: CurrencyChoice;
  readonly rates: CurrencyRates | null;
  readonly onChange: (value: CurrencyChoice) => void;
}) {
  const name = useId();
  const narrow = useNarrowScreen();
  const tip = <InfoTip label="Как пересчитаны деньги" text={ratesTip(props.rates)} />;
  return (
    <div className="cmp-ccy">
      {narrow ? (
        <div className="of-ccy-l">
          <span aria-hidden="true">Валюта денег</span>
          {tip}
        </div>
      ) : null}
      <fieldset className="ccy">
        <legend className="vh">Валюта денег</legend>
        <div className="ccy-seg">
          {CURRENCIES.map((option) => (
            <label key={option.value}>
              <input
                type="radio"
                name={name}
                value={option.value}
                checked={props.value === option.value}
                onChange={() => props.onChange(option.value)}
              />
              <span aria-label={option.name}>{option.label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      {narrow ? null : tip}
    </div>
  );
}
