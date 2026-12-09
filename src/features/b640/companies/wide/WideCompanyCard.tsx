import { useState } from 'react';
import type { B640CompanyPerson } from '../../../../../shared/b640Companies';
import { useCurrencyRates } from '../../../vacancies/useCurrencyRates';
import { Button, Icon, Link, StatusLine } from '../../kit';
import { buildNodePath } from '../../routes';
import type { MoneyCurrency } from '../../vacancies/format';
import { SERVER_SORT, nextSort, sortItems, type SortState } from '../../vacancies/list/sortModel';
import { TableBlock } from '../../vacancies/list/TableBlock';
import { useRowInteractions } from '../../vacancies/list/useRowInteractions';
import { useVacancyLinks } from '../../vacancies/vacancyLinks';
import { OtherVacancies } from '../card/CompanyVacancies';
import type { PeopleDraft, PeopleNext } from '../card/CompanyPeople';
import type { CompanyCard } from '../card/useCompany';
import type { CompanyPeopleState } from '../card/usePeople';
import { formatCount } from '../format';
import { RetryLine } from '../RetryLine';
import type { CompanyWant } from '../useCompanyWant';
import { writeToLabel } from '../writeTo';
import { initials } from './initials';
import { WidePeople } from './WidePeople';
import './companies-wide.css';
import './companies-390.css';

const PAGE = 20;

type LoadedCard = CompanyCard & { readonly details: NonNullable<CompanyCard['details']> };

export interface WideCompanyCardProps {
  readonly card: LoadedCard;
  readonly want: CompanyWant;
  readonly people: CompanyPeopleState;
  readonly next: PeopleNext;
  readonly draft: PeopleDraft;
  /** Знакомый из круга 1: главное действие шапки — написать ему. */
  readonly known: B640CompanyPerson | undefined;
  readonly onWrite: (person: B640CompanyPerson) => void;
}

function Head({ card, want, known, onWrite }: WideCompanyCardProps) {
  const { company, site } = card.details;
  const facts = [company.industry, company.location, site].filter(Boolean).join(' · ');
  return (
    <section className="cow-head" aria-labelledby="co-name">
      <span className="cow-logo" aria-hidden="true">
        {initials(company.name)}
      </span>
      <div>
        <h2 id="co-name">{company.name}</h2>
        {facts ? <p>{facts}</p> : null}
      </div>
      <div className="cow-head-acts">
        {known ? (
          <button className="btn is-primary" type="button" onClick={() => onWrite(known)}>
            {writeToLabel(known.name ?? '')}
          </button>
        ) : null}
        <button
          className="chip"
          type="button"
          aria-pressed={company.want}
          disabled={want.busyKey === company.key}
          onClick={() => void want.toggle({ key: company.key, name: company.name, want: company.want })}
        >
          Хочу в компанию
        </button>
      </div>
      {want.failed ? <RetryLine text="Не удалось сохранить отметку «Хочу»." onRetry={want.retry} /> : null}
    </section>
  );
}

/** Та же таблица, что в подборке: сортировка, валюта, закладка и раскрытие строки. */
function RoleTable({ card }: { readonly card: LoadedCard }) {
  const links = useVacancyLinks();
  const rates = useCurrencyRates();
  const rows = useRowInteractions(links);
  const [sort, setSort] = useState<SortState | null>(null);
  const [currency, setCurrency] = useState<MoneyCurrency>('RUB');
  const items = sortItems(
    card.vacancies.filter((item) => !rows.hiddenIds.has(item.cluster.id)),
    sort,
    rates,
  );
  return (
    <div className="col vl vt-wrap is-v6">
      <TableBlock
        items={items}
        env={{ currency, rates, noRole: false }}
        sort={sort ?? SERVER_SORT}
        onSort={(key) => setSort((current) => nextSort(current ?? SERVER_SORT, key))}
        links={links}
        rows={rows}
        rates={rates}
        currency={{ value: currency, onChange: setCurrency }}
        collapsed
      />
    </div>
  );
}

function Vacancies({ card }: { readonly card: LoadedCard }) {
  const { roleTotal, otherVacancies, otherTotal } = card.details;
  const rates = useCurrencyRates();
  const left = roleTotal - card.vacancies.length;
  return (
    <section className="cow-vacs" aria-labelledby="co-vac">
      <h2 id="co-vac" tabIndex={-1}>
        Вакансии по вашим ролям · <span className="num">{formatCount(roleTotal)}</span>
      </h2>
      {card.vacancies.length === 0 ? (
        <div className="cow-none">
          <b role="status">Подходящих вакансий сейчас нет</b>
        </div>
      ) : (
        <RoleTable card={card} />
      )}
      {left > 0 ? (
        <div className="cow-foot">
          <Button busy={card.moreBusy} onClick={() => void card.loadMore()}>
            {`Показать ещё ${Math.min(PAGE, left)}`}
          </Button>
        </div>
      ) : null}
      {card.moreFailed ? <StatusLine state="err" text="Не удалось загрузить. Нажмите ещё раз." /> : null}
      <OtherVacancies others={otherVacancies} total={otherTotal} rates={rates} />
    </section>
  );
}

/** Карточка компании на широком экране по макету v2 g19. */
export function WideCompanyCard(props: WideCompanyCardProps) {
  return (
    <>
      <Link className="cow-crumb" to={buildNodePath('v10')}>
        <Icon name="left" />
        <span>Компании</span>
      </Link>
      <Head {...props} />
      <Vacancies card={props.card} />
      <WidePeople state={props.people} next={props.next} draft={props.draft} />
    </>
  );
}
