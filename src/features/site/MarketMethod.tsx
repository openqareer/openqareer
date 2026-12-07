import React from 'react';
import { pluralRu } from '../../../shared/pluralRu';
import {
  MIN_REPORT_SAMPLE,
  type MarketDashboardExtras,
  type MarketLiveCounts,
  type MarketReport,
} from '../../../shared/marketReport';
import {
  DEDUP_STEPS,
  EMPLOYER_BOARD_PLATFORMS,
  LIMITATIONS,
  METHOD_ANCHOR,
  METHOD_LABEL,
  OPEN_FEED_NAMES,
  REFRESH_FACTS,
  SALARY_PROVIDER_NAMES,
  sourceGroupLabel,
} from '../../../shared/marketMethod';

function num(value: number): string {
  return value.toLocaleString('ru-RU').replace(/\u00a0/gu, ' ');
}

function date(iso: string): string {
  const [year, month, day] = iso.split('-');
  return `${day}.${month}.${year}`;
}

function share(part: number, whole: number): string {
  return `${Math.round((part / Math.max(1, whole)) * 100)} %`;
}

function list(names: readonly string[]): string {
  return names.join(', ');
}

function SourceTable({ groups }: { readonly groups: MarketDashboardExtras['sourceGroups'] }) {
  return (
    <>
      <table className="sp-table">
        <thead>
          <tr>
            <th scope="col">Группа</th>
            <th scope="col" className="n">
              вакансий
            </th>
            <th scope="col" className="n">
              источников
            </th>
          </tr>
        </thead>
        <tbody>
          {groups.map((group) => (
            <tr key={group.category}>
              <th scope="row">{sourceGroupLabel(group.category)}</th>
              <td className="n" data-l="вакансий">
                {num(group.count)}
              </td>
              <td className="n" data-l="источников">
                {num(group.sources)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mr-meta">
        Одна вакансия может быть на нескольких площадках, поэтому сумма по группам больше числа
        вакансий в каталоге: при подсчёте каталога дубли сводятся в одну карточку.
      </p>
    </>
  );
}

function DataOrigin({ extras }: { readonly extras: MarketDashboardExtras | null }) {
  return (
    <div className="mr-how-block">
      <h3>Откуда данные</h3>
      {extras && extras.sourceGroups.length > 0 ? (
        <SourceTable groups={extras.sourceGroups} />
      ) : null}
      <ul>
        <li>Доски работодателей: {list(EMPLOYER_BOARD_PLATFORMS)}.</li>
        <li>Открытые ленты, агрегаторы и карьерные сайты: {list(OPEN_FEED_NAMES)}.</li>
        <li>Отдельно: hh.ru, LinkedIn (гостевой список вакансий) и публичные Telegram-каналы.</li>
      </ul>
    </div>
  );
}

function SalaryMethod({ report }: { readonly report: MarketReport }) {
  return (
    <div className="mr-how-block">
      <h3>Как считаем зарплаты</h3>
      <ul>
        <li>
          В расчёт входят только вилки с явной валютой, явным периодом оплаты (в час, в месяц, в
          год) и обеими границами.
        </li>
        <li>
          Период берём из ответа самой площадки и не угадываем по размеру суммы. Сегодня его
          называют {list(SALARY_PROVIDER_NAMES)}: только их вилки попадают в медианы.
        </li>
        <li>Медианы «от» и «до» считаются отдельно.</li>
        <li>
          Валюты и периоды не смешиваем и не пересчитываем: у каждой пары своя строка, суммы такие,
          как указал работодатель.
        </li>
        <li>
          Группы меньше {MIN_REPORT_SAMPLE} вилок скрыты
          {report.hiddenSalaryGroups > 0
            ? `: сейчас скрыто ${pluralRu(report.hiddenSalaryGroups, ['группа', 'группы', 'групп'])}`
            : ''}
          .
        </li>
        <li>
          Период — с 1 января {report.year} года. В выборку вошло {num(report.withPeriodisedRange)}{' '}
          вилок из {num(report.vacancies)} вакансий года; размер выборки показан у каждой таблицы.
        </li>
      </ul>
    </div>
  );
}

function Limitations({
  report,
  extras,
}: {
  readonly report: MarketReport;
  readonly extras: MarketDashboardExtras | null;
}) {
  const total = extras?.sourceGroups.reduce((sum, group) => sum + group.count, 0) ?? 0;
  const boards = extras?.sourceGroups.find((group) => group.category === 'ATS компаний');
  return (
    <div className="mr-how-block">
      <h3>Ограничения</h3>
      <ul>
        {LIMITATIONS.map((text) => (
          <li key={text}>{text}</li>
        ))}
        <li>
          Зарплатная вилка с явным периодом есть примерно у{' '}
          {share(report.withPeriodisedRange, report.vacancies)} вакансий года.
        </li>
        {boards && total > 0 ? (
          <li>
            На прямые доски компаний приходится {share(boards.count, total)} записей источников.
          </li>
        ) : null}
      </ul>
    </div>
  );
}

export function MethodPanel({
  report,
  live,
  extras,
}: {
  readonly report: MarketReport;
  readonly live: MarketLiveCounts | null;
  readonly extras: MarketDashboardExtras | null;
}) {
  const updated = live?.updatedAt ?? report.generatedAt;
  return (
    <section className="mr-panel mr-span-12 mr-how" id={METHOD_ANCHOR} aria-labelledby="h-method">
      <div className="mr-panel-head">
        <h2 id="h-method">{METHOD_LABEL}</h2>
        <span className="mr-meta">Обновлено {date(updated)}</span>
      </div>
      <div className="mr-how-grid">
        <DataOrigin extras={extras} />
        <SalaryMethod report={report} />
        <div className="mr-how-block">
          <h3>Как убираем дубли и устаревшее</h3>
          <ul>
            {DEDUP_STEPS.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </div>
        <Limitations report={report} extras={extras} />
        <div className="mr-how-block">
          <h3>Обновление</h3>
          <ul>
            <li>
              Последнее обновление: {date(updated)}; годовой отчёт посчитан{' '}
              {date(report.generatedAt)}.
            </li>
            {REFRESH_FACTS.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
