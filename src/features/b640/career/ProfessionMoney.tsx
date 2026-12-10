import { useState } from 'react';
import { InfoTip, StatusLine } from '../kit';
import type { RoleRow } from './rolesModel';
import { saveLowerIncome, type LowerIncomeAnswer, type ProfessionWage } from './professionPathApi';
import { formatFork, incomeShift, parseWage, shiftPhrase } from './professionPathModel';

const ANSWERS: ReadonlyArray<readonly [LowerIncomeAnswer, string]> = [
  ['yes', 'Да'],
  ['no', 'Нет'],
  ['depends', 'Зависит'],
];

function LowerIncomeAsk(props: {
  readonly range: string;
  readonly initial: LowerIncomeAnswer | null;
}) {
  const [answer, setAnswer] = useState(props.initial);
  const [failed, setFailed] = useState(false);
  const choose = async (next: LowerIncomeAnswer) => {
    const before = answer;
    setAnswer(next);
    setFailed(false);
    try {
      setAnswer(await saveLowerIncome(next));
    } catch {
      setAnswer(before);
      setFailed(true);
    }
  };
  return (
    <fieldset className="optin s11-ask">
      <legend>Готовы на время перехода к доходу на {props.range} ниже?</legend>
      <div className="chips" role="group" aria-label="Ответ">
        {ANSWERS.map(([value, label]) => (
          <button
            className="chip"
            type="button"
            key={value}
            aria-pressed={answer === value}
            onClick={() => void choose(value)}
          >
            {label}
          </button>
        ))}
      </div>
      {failed ? <StatusLine state="err" text="Ответ не сохранился. Попробуйте ещё раз." /> : null}
    </fieldset>
  );
}

function Line(props: { readonly title: string; readonly note?: string; readonly value: string }) {
  return (
    <div className="cr-row-line">
      <div className="cr-grow">
        <b>{props.title}</b>
        {props.note ? <span className="cr-s">{props.note}</span> : null}
      </div>
      <span className="num">{props.value}</span>
    </div>
  );
}

function Comparison(props: {
  readonly wage: Extract<ProfessionWage, { state: 'ready' }>;
  readonly current: number;
  readonly answer: LowerIncomeAnswer | null;
  readonly bridge: RoleRow | null;
  readonly target: string;
}) {
  const { wage, current, bridge } = props;
  const shift = incomeShift(wage.min, wage.max, current);
  const range = shift.kind === 'same' ? '' : `${shift.from}–${shift.to} %`;
  const bridgeWage = bridge ? parseWage(bridge.wage) : null;
  return (
    <>
      <div className="cr-lines">
        <Line title="Сейчас" value={`${current.toLocaleString('ru-RU')} ₽`} />
        {bridge && bridgeWage ? (
          <Line
            title="Промежуточная роль"
            note={shiftPhrase(bridgeWage.min, bridgeWage.max, current)}
            value={bridge.wage ?? ''}
          />
        ) : null}
        <Line
          title={props.target}
          note={shiftPhrase(wage.min, wage.max, current)}
          value={formatFork(wage.min, wage.max)}
        />
      </div>
      {shift.kind === 'lower' ? <LowerIncomeAsk range={range} initial={props.answer} /> : null}
    </>
  );
}

/** «Доход при переходе»: вилка профессии; сравнение — только если доход указан в профиле. */
export function ProfessionMoney(props: {
  readonly wage: ProfessionWage;
  readonly current: number | null;
  readonly answer: LowerIncomeAnswer | null;
  readonly bridge: RoleRow | null;
  readonly target: string;
}) {
  const { wage } = props;
  const tip =
    wage.state === 'ready'
      ? `Вилка — по ${wage.sampleSize} вакансиям с указанной зарплатой за 30 дней.`
      : 'Вилку показываем, когда вакансий с указанной зарплатой хватает для расчёта.';
  return (
    <section className="card cr-card" aria-labelledby="money-title">
      <div className="cr-sec-h">
        <h2 id="money-title">
          Доход при переходе
          <InfoTip label="Как посчитано" text={tip} />
        </h2>
      </div>
      {wage.state === 'ready' ? (
        props.current ? (
          <Comparison
            wage={wage}
            current={props.current}
            answer={props.answer}
            bridge={props.bridge}
            target={props.target}
          />
        ) : (
          <p className="cr-money s11-metric num">{formatFork(wage.min, wage.max)}</p>
        )
      ) : (
        <p className="cr-sum">Мало данных: вакансий с зарплатой {wage.sampleSize}</p>
      )}
    </section>
  );
}
