import type { B640CompanyItem } from '../../../../../shared/b640Companies';
import type { CandidateCompanySort } from '../../../../../shared/candidateCompany';
import { Button, Link, StatusLine } from '../../kit';
import { buildNodePath } from '../../routes';
import { CompanySeg } from '../CompanySeg';
import { companyWord, formatCount, vacancyWord } from '../format';
import { PlaceChips } from '../list/PlaceFilters';
import type { CompanyList } from '../list/useCompanyList';
import { RetryLine } from '../RetryLine';
import { initials } from './initials';
import { WideFiltersButton } from './WideFiltersSheet';
import './companies-wide.css';
import './companies-390.css';

const PAGE = 20;

const SORTS: ReadonlyArray<{ readonly id: CandidateCompanySort; readonly label: string }> = [
  { id: 'default', label: 'где больше вакансий' },
  { id: 'contacts', label: 'где больше связей' },
  { id: 'alphabetical', label: 'по алфавиту' },
];

function Bar({ list }: { readonly list: CompanyList }) {
  const all = formatCount(list.counts?.all ?? list.total);
  return (
    <div className="cow-bar">
      <CompanySeg current="v10" all={list.counts?.all} want={list.counts?.want} />
      <div className="cow-q">
        <label className="vh" htmlFor="co-q">{`Поиск среди ${all} компаний`}</label>
        <input
          id="co-q"
          type="text"
          inputMode="search"
          placeholder={`Поиск среди ${all}`}
          value={list.query.search}
          onChange={(event) => list.setSearch(event.target.value)}
        />
      </div>
      <WideFiltersButton list={list} />
    </div>
  );
}

function QuickFilters({ list }: { readonly list: CompanyList }) {
  const { counts, query } = list;
  if (!counts) return null;
  const only = (filter: 'contacts' | 'recruiter') =>
    list.setFilter(query.filter === filter ? 'all' : filter);
  const chip = (on: boolean, label: string, count: number, onClick: () => void) => (
    <button className="chip" type="button" aria-pressed={on} onClick={onClick}>
      {label} · <span className="num">{formatCount(count)}</span>
    </button>
  );
  return (
    <div className="cow-chips" role="group" aria-label="Фильтры компаний">
      {counts.contacts === null
        ? null
        : chip(query.filter === 'contacts', 'Есть мои связи', counts.contacts, () => only('contacts'))}
      {chip(query.filter === 'recruiter', 'Рекрутер известен', counts.recruiter, () => only('recruiter'))}
      {counts.relocation > 0
        ? chip(query.relocation, 'Помогают с переездом', counts.relocation, () =>
            list.setPlace({ relocation: !query.relocation, city: query.city }),
          )
        : null}
    </div>
  );
}

function CountHead({ list }: { readonly list: CompanyList }) {
  return (
    <div className="cow-count">
      <h2 id="co-title">
        <span className="num">{formatCount(list.total)}</span> {companyWord(list.total)}
      </h2>
      <span>с вакансиями по вашим ролям</span>
      <label className="cow-sort">
        <span>Сначала</span>
        <select
          aria-label="Порядок"
          value={list.query.sort}
          onChange={(event) => list.setSort(event.target.value as CandidateCompanySort)}
        >
          {SORTS.map((option) => (
            <option key={option.id} value={option.id}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

const linksText = (count: number | null): string => {
  if (count === null) return '';
  return count === 0 ? 'нет связей' : `${formatCount(count)} в связях`;
};

function Row({ company }: { readonly company: B640CompanyItem }) {
  const to = buildNodePath('v10b', { companyId: company.key });
  const sub = [company.industry, company.location].filter(Boolean).join(' · ');
  return (
    <li className="cow-row">
      <span className="cow-logo" aria-hidden="true">
        {initials(company.name)}
      </span>
      <div className="cow-name">
        <h3>
          <Link to={to}>{company.name}</Link>
        </h3>
        {sub ? <div>{sub}</div> : null}
      </div>
      <div className="cow-n">
        <b className="num">
          {formatCount(company.vacancyCount)} {vacancyWord(company.vacancyCount)}
        </b>
        <span>{linksText(company.contactsCount)}</span>
      </div>
      <Link className="btn is-quiet" to={to} aria-label={`Открыть: ${company.name}`}>
        Открыть
      </Link>
    </li>
  );
}

function Foot({ list }: { readonly list: CompanyList }) {
  const left = list.total - list.items.length;
  if (left <= 0) return null;
  return (
    <div className="cow-foot">
      <span className="num">{`Показано ${formatCount(list.items.length)} из ${formatCount(list.total)}`}</span>
      <Button busy={list.moreBusy} onClick={() => void list.loadMore()}>
        {`Показать ещё ${Math.min(PAGE, left)}`}
      </Button>
      {list.moreFailed ? (
        <StatusLine state="err" text={`Не удалось загрузить следующие ${Math.min(PAGE, left)}.`} />
      ) : null}
    </div>
  );
}

/** Какой быстрый фильтр снять одной кнопкой в пустом списке (g18z). */
function narrowing(list: CompanyList): { readonly label: string; readonly drop: () => void } | null {
  const { filter, relocation, city, search } = list.query;
  const place = { relocation, city };
  if (filter === 'recruiter') return { label: 'Рекрутер известен', drop: () => list.setFilter('all') };
  if (filter === 'contacts') return { label: 'Есть мои связи', drop: () => list.setFilter('all') };
  if (city) return { label: city, drop: () => list.setPlace({ ...place, city: null }) };
  if (relocation) return { label: 'Помогают с переездом', drop: () => list.setPlace({ ...place, relocation: false }) };
  if (search) return { label: 'поиск', drop: () => list.setSearch('') };
  return null;
}

function Empty({ list }: { readonly list: CompanyList }) {
  const { filter, relocation, city, search } = list.query;
  if (relocation && filter === 'all' && !search) {
    return (
      <div className="cow-empty" role="status">
        <b>{city ? 'В этом городе компаний с переездом не нашли' : 'Компаний, которые помогают с переездом, не нашли'}</b>
        <Link className="btn is-line" to={buildNodePath('s07')}>
          Посмотреть удалённую работу
        </Link>
      </div>
    );
  }
  const narrow = narrowing(list);
  if (!narrow) {
    return (
      <div className="cow-empty" role="status">
        <b>В подборке пока нет компаний</b>
        <p>Компании появятся вместе с вакансиями по вашим ролям</p>
        <Link className="btn is-line" to={buildNodePath('s10')}>
          Изменить роли
        </Link>
      </div>
    );
  }
  const reset = () => {
    list.setSearch('');
    list.setFilter('all');
    list.setPlace({ relocation: false, city: null });
  };
  return (
    <div className="cow-empty" role="status">
      <b>Таких компаний в подборке нет</b>
      <div>
        <Button onClick={narrow.drop}>{`Снять: ${narrow.label}`}</Button>
        <Button variant="quiet" onClick={reset}>
          Снять все фильтры
        </Button>
      </div>
    </div>
  );
}

function Body({ list }: { readonly list: CompanyList }) {
  if (list.load === 'loading' && !list.items.length) {
    return <StatusLine state="wait" text="Загружаем компании" />;
  }
  if (list.load === 'error') return <RetryLine text="Не удалось загрузить компании." onRetry={list.retry} />;
  if (!list.items.length) return <Empty list={list} />;
  return (
    <>
      <CountHead list={list} />
      <ul className="cow-list" aria-busy={list.load === 'loading' || undefined}>
        {list.items.map((company) => (
          <Row key={company.key} company={company} />
        ))}
      </ul>
      <Foot list={list} />
    </>
  );
}

/** Компании подборки на широком экране по макету v2 g18. */
export function WideCompanyList({ list }: { readonly list: CompanyList }) {
  return (
    <div className="page cow" data-b640-node="v10" data-b640-section="companies">
      <Bar list={list} />
      <QuickFilters list={list} />
      {list.query.city ? (
        <PlaceChips place={{ relocation: list.query.relocation, city: list.query.city }} onChange={list.setPlace} />
      ) : null}
      <Body list={list} />
    </div>
  );
}
