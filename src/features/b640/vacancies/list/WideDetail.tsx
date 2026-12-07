import { useEffect, useMemo, useState } from 'react';
import { convertAmount } from '../../../../../shared/currencyRates';
import { monthlySalary } from '../../../../../shared/monthlyRubSalary';
import type { MatchedVacancyItem } from '../../../coach/cabinetTypes';
import { useVacancyDetail } from '../../../vacancies/vacancyDetailApi';
import { readVacancyFit } from '../../../vacancies/vacancyFitApi';
import { getVacancyConnectionCircles } from '../../../vacancies/vacancyLetterApi';
import type { VacancyFitView } from '../../../../../shared/vacancyFit';
import { pressApply } from '../../apply/applyIntent';
import { Link } from '../../kit';
import { buildNodePath } from '../../routes';
import { AppliedLink } from '../card/AppliedLink';
import type { Expectation } from '../card/moneyScale';
import { rowMoneyView } from '../format';
import { briefView, type BriefView } from './briefLines';
import { RowMenu, type RowMenuActions } from './RowMenu';
import { useDetailCompany, useExpectation } from './useDetailFacts';
import { fitSummary, inline } from './wideModel';
import { CompanyName, type RowEnv } from './VacancyRow';

interface Read {
  readonly brief?: BriefView;
  readonly fit?: VacancyFitView | null;
}

/** Задачи, требования и расчёт раскрытой вакансии. */
function useRowRead(clusterId: string): Read {
  const detail = useVacancyDetail(clusterId, true);
  const [read, setRead] = useState<{ readonly id: string; readonly view: VacancyFitView | null }>();
  useEffect(() => {
    const controller = new AbortController();
    readVacancyFit(clusterId, controller.signal).then(
      (view) => setRead({ id: clusterId, view }),
      () => {
        if (!controller.signal.aborted) setRead({ id: clusterId, view: null });
      },
    );
    return () => controller.abort();
  }, [clusterId]);
  const fit = read?.id === clusterId ? read.view : undefined;
  const raw = detail.status === 'ready' && !detail.detail.pending && !detail.detail.textHidden ? detail.detail.brief : undefined;
  const brief = useMemo(() => (raw ? briefView(raw, fit ?? undefined) : undefined), [raw, fit]);
  return { brief, fit };
}

/** Знакомые первого круга: первое имя и сколько их ещё. */
function useFriends(clusterId: string): { name: string; rest: number } | null {
  const [friends, setFriends] = useState<{ name: string; rest: number } | null>(null);
  useEffect(() => {
    let alive = true;
    getVacancyConnectionCircles(clusterId).then(
      (result) => {
        const first = result.circles.find((circle) => circle.circle === 1 && circle.state === 'available');
        const names = (first?.paths ?? []).filter((path) => path.source !== 'cold').flatMap((path) => path.recipient.fullName?.trim() || []);
        if (alive) setFriends(names[0] ? { name: names[0], rest: names.length - 1 } : null);
      },
      () => alive && setFriends(null),
    );
    return () => {
      alive = false;
    };
  }, [clusterId]);
  return friends;
}

/** Валюта, в которой написана вилка: выбранная, а в «как в вакансии» — самой вакансии. */
function shownCurrency(item: MatchedVacancyItem, env: RowEnv): string {
  if (env.currency !== 'ORIG') return env.currency;
  return monthlySalary(item.cluster.salary, env.rates)?.currency ?? 'RUB';
}

/** «250» в рублях (тысячи, как в вилке), в другой валюте — сумма целиком со знаком кода. */
const asked = (amount: number, currency: string): string =>
  currency === 'RUB' || currency === 'RUR' ? String(Math.round(amount / 1000)) : `${Math.round(amount).toLocaleString('ru-RU')} ${currency}`;

/** «260–300 тыс. ₽, вы просите от 250. Можно просить от 260». */
export function moneyLine(item: MatchedVacancyItem, env: RowEnv, expectation: Expectation | undefined): string {
  const view = rowMoneyView(item, env);
  const target = shownCurrency(item, env);
  const floor = expectation ? convertAmount(expectation.amount, expectation.currency, target, env.rates) : undefined;
  if (floor === undefined) return view.text;
  const salary = monthlySalary(item.cluster.salary, env.rates);
  const from = salary?.from !== undefined && salary.currency ? convertAmount(salary.from, salary.currency, target, env.rates) : undefined;
  const line = `${view.text}, вы просите от ${asked(floor, target)}`;
  return from !== undefined && from > floor ? `${line}. Можно просить от ${asked(from, target)}` : line;
}

function Lines({ item, env, read }: { item: MatchedVacancyItem; env: RowEnv; read: Read }) {
  const summary = fitSummary(read.fit);
  const expectation = useExpectation();
  const { duties = [], requirements = [], opening = '' } = read.brief ?? {};
  const ordered = [...requirements].sort((a, b) => Number(a.missing) - Number(b.missing));
  return (
    <div className="vw-main">
      {summary ? <h4>{summary.title}</h4> : null}
      {summary && summary.missing.length > 0 ? <p>Не хватает: {summary.missing.join(', ')}.</p> : null}
      <p>
        <b>Деньги:</b> {moneyLine(item, env, expectation)}
      </p>
      {duties.length > 0 ? (
        <p>
          <b>Задачи:</b> {duties.map(inline).join(', ')}
        </p>
      ) : null}
      {ordered.length > 0 ? (
        <p>
          <b>Требования:</b>{' '}
          {ordered.map((line, index) => (
            <span key={index}>
              {index > 0 ? ', ' : ''}
              {inline(line.text)}
              {line.missing ? <span className="vw-pill is-warn">нет в опыте</span> : null}
            </span>
          ))}
        </p>
      ) : null}
      {opening ? <p>{opening}</p> : null}
      {summary ? (
        <details className="vw-how">
          <summary>Как посчитано</summary>
          <p>{summary.how}</p>
        </details>
      ) : null}
    </div>
  );
}

function Side({ item }: { item: MatchedVacancyItem }) {
  const { cluster } = item;
  const company = cluster.canonicalCompany ?? '';
  const card = useDetailCompany(company)?.company;
  const industry = card?.industry || cluster.companyFeatures?.industry;
  const friends = useFriends(cluster.id);
  return (
    <div className="vw-side">
      {company && industry ? (
        <div className="vw-ind">
          <b>
            <CompanyName name={company} />:
          </b>{' '}
          {industry}
        </div>
      ) : null}
      {friends ? (
        <div>
          В компании из «Мои связи»: <b>{friends.name}</b>
          {friends.rest > 0 ? ` и ещё ${friends.rest}` : ''}
        </div>
      ) : null}
    </div>
  );
}

export interface WideDetailProps {
  readonly item: MatchedVacancyItem;
  readonly env: RowEnv;
  readonly responseId?: string | undefined;
  readonly actions?: RowMenuActions | undefined;
}

/** Раскрытая вакансия (g14): вывод по требованиям слева, компания и «Откликнуться» справа. */
export function WideDetail({ item, env, responseId, actions }: WideDetailProps) {
  const { cluster } = item;
  const read = useRowRead(cluster.id);
  const [hiding, setHiding] = useState(false);
  return (
    <section className="vw-more" id={`vacancy-details-${cluster.id}`} aria-label={`Сводка: ${cluster.canonicalTitle} · ${cluster.canonicalCompany ?? ''}`}>
      <Lines item={item} env={env} read={read} />
      <Side item={item} />
      <div className="vw-cta">
        {responseId ? (
          <AppliedLink responseId={responseId} className="btn is-primary vw-lg" />
        ) : (
          <Link className="btn is-primary vw-lg" to={buildNodePath('o02', { responseId: cluster.id })} onClick={() => pressApply(cluster.id)}>
            Откликнуться
          </Link>
        )}
        {actions ? (
          <div className="va vw-no">
            <button className="btn is-quiet" type="button" aria-expanded={hiding} onClick={() => setHiding((value) => !value)}>
              Не подходит
            </button>
            {hiding ? <RowMenu item={item} initialView="hide" actions={actions} onClose={() => setHiding(false)} /> : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}
