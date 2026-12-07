import { useEffect, useId, useState, type ReactNode } from 'react';
import { conditionsPath } from '../../career/careerPaths';
import { Icon, Link, type IconName } from '../../kit';
import { vacanciesWord } from '../format';
import type { MoneyCurrency } from '../format';
import type { FilterOption } from './filterOptions';
import { CURRENCY_OPTIONS, REMOTE_LOCATION, toggleValue, type DateId } from './filterModel';
import { DEFAULT_LIST_SORT, type SortState } from './sortModel';
import { matchesRemoteFrom, placeSide, type RemoteFrom, type WhereId } from './whereModel';
import type { FilterSheetProps } from './FilterSheet';

const SORTS: ReadonlyArray<{ readonly label: string; readonly sort: SortState }> = [
  { label: 'С большим совпадением', sort: DEFAULT_LIST_SORT },
  { label: 'С большей зарплатой', sort: { key: 'money', dir: 'desc' } },
  { label: 'Новые', sort: { key: 'date', dir: 'desc' } },
];
const DATES: ReadonlyArray<{ readonly id: DateId; readonly label: string }> = [
  { id: 'today', label: 'Сегодня' },
  { id: '7', label: 'За неделю' },
  { id: '30', label: 'За месяц' },
];
const FORMATS = [
  { id: 'office', label: 'Офис' },
  { id: 'hybrid', label: 'Гибрид' },
] as const;
const TILES: ReadonlyArray<{
  readonly id: WhereId;
  readonly label: string;
  readonly icon: IconName;
}> = [
  { id: 'ru', label: 'В России', icon: 'pin' },
  { id: 'remote', label: 'Удалённо', icon: 'devices' },
  { id: 'abroad', label: 'За рубежом', icon: 'plane' },
];
const CITY_COUNT = 3;
const TOP_ROLES = 3;
const NEXT_ROLES = 2;

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="vw-grp">
      <legend>{title}</legend>
      {children}
    </fieldset>
  );
}

function Chip(props: { pressed: boolean; onClick: () => void; children: ReactNode; count?: number | undefined }) {
  return (
    <button className="vw-chip" type="button" aria-pressed={props.pressed} onClick={props.onClick}>
      {props.children}
      {props.count === undefined ? null : <span className="vw-cn">{props.count}</span>}
    </button>
  );
}

/** Сумма чисел мест одной стороны; пока чисел нет (подборка читается) — `undefined`. */
function sideCount(places: readonly FilterOption[], id: WhereId): number | undefined {
  if (places.some((place) => place.count === undefined)) return undefined;
  if (id === 'remote') return places.find((place) => place.id === REMOTE_LOCATION)?.count ?? 0;
  return places.filter((place) => place.id !== REMOTE_LOCATION && placeSide(place.id) === id).reduce((sum, place) => sum + (place.count ?? 0), 0);
}

function Cities({ filters, options, onChange, loaded }: FilterSheetProps) {
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState('');
  const cities = options.locations.filter((place) => place.id !== REMOTE_LOCATION);
  const chosen = filters.locations;
  const needle = query.trim().toLocaleLowerCase('ru-RU');
  const shown = needle ? cities.filter((city) => city.label.toLocaleLowerCase('ru-RU').includes(needle)).slice(0, 8) : cities.filter((city, index) => index < CITY_COUNT || chosen.includes(city.id));
  const reloc = loaded.complete ? loaded.items.filter((item) => item.cluster.companyFeatures?.relocation === true).length : undefined;
  return (
    <>
      <span className="vw-sub">Города</span>
      <div className="vw-chips">
        {shown.map((city) => (
          <Chip key={city.id} pressed={chosen.includes(city.id)} count={city.count} onClick={() => onChange({ ...filters, locations: toggleValue(chosen, city.id) })}>
            {city.label}
          </Chip>
        ))}
        <Chip pressed={filters.reloc} count={reloc} onClick={() => onChange({ ...filters, reloc: !filters.reloc })}>
          С переездом
        </Chip>
        {cities.length > CITY_COUNT ? (
          <button className="vw-chip is-add" type="button" aria-expanded={adding} onClick={() => setAdding(!adding)}>
            <Icon name="plus" />
            Город
          </button>
        ) : null}
      </div>
      {adding ? <input className="vw-input" aria-label="Найти город" placeholder="Найти город" value={query} onChange={(event) => setQuery(event.target.value)} /> : null}
    </>
  );
}

function Where(props: FilterSheetProps) {
  const { filters, options, onChange } = props;
  const where = filters.where ?? [];
  // Число у «откуда работаете» — только когда подборка дочитана целиком.
  const remote = props.loaded.items.filter((item) => item.cluster.isRemote);
  const count = (id: RemoteFrom) => (props.loaded.complete ? remote.filter((item) => matchesRemoteFrom(item, id)).length : undefined);
  const from = (id: RemoteFrom, label: string) => (
    <Chip pressed={filters.remoteFrom === id} count={count(id)} onClick={() => onChange({ ...filters, remoteFrom: filters.remoteFrom === id ? undefined : id })}>
      {label}
    </Chip>
  );
  return (
    <Group title="Где работать">
      <div className="vw-tiles">
        {TILES.map((tile) => {
          const count = sideCount(options.locations, tile.id);
          return (
            <button
              key={tile.id}
              className="vw-tile"
              type="button"
              aria-pressed={where.includes(tile.id)}
              onClick={() => onChange({ ...filters, where: toggleValue(where, tile.id) as readonly WhereId[] })}
            >
              <Icon name={tile.icon} />
              <span className="vw-tile-t">{tile.label}</span>
              <span className="vw-tile-n">{count === undefined ? ' ' : `${count} ${vacanciesWord(count)}`}</span>
              <Icon name="check" className="vw-tile-c" />
            </button>
          );
        })}
      </div>
      <Cities {...props} />
      <span className="vw-sub">Удалённо, откуда работаете</span>
      <div className="vw-chips">
        {from('ru', 'Из России')}
        {from('any', 'Из любой страны')}
      </div>
    </Group>
  );
}

function Roles({ filters, options, onChange }: FilterSheetProps) {
  const [query, setQuery] = useState('');
  const [all, setAll] = useState(false);
  const needle = query.trim().toLocaleLowerCase('ru-RU');
  const found = needle ? options.roles.filter((role) => role.label.toLocaleLowerCase('ru-RU').includes(needle)) : options.roles;
  const top = found.slice(0, TOP_ROLES);
  const rest = found.slice(TOP_ROLES);
  const shown = all || needle ? rest : rest.filter((role, index) => index < NEXT_ROLES || filters.roles.includes(role.id));
  const chip = (role: FilterOption) => (
    <Chip key={role.id} pressed={filters.roles.includes(role.id)} count={role.count} onClick={() => onChange({ ...filters, roles: toggleValue(filters.roles, role.id) })}>
      {role.label}
    </Chip>
  );
  return (
    <Group title="Роли">
      <input className="vw-input" aria-label="Найти роль" placeholder="Найти роль" value={query} onChange={(event) => setQuery(event.target.value)} />
      {top.length > 0 ? (
        <>
          <p className="vw-sub">Частые</p>
          <div className="vw-chips">{top.map(chip)}</div>
        </>
      ) : null}
      {rest.length > 0 ? (
        <>
          <p className="vw-sub">Остальные</p>
          <div className="vw-chips">
            {shown.map(chip)}
            {rest.length > shown.length ? (
              <button className="vw-chip is-add" type="button" onClick={() => setAll(true)}>
                Показать ещё {rest.length - shown.length}
              </button>
            ) : null}
          </div>
        </>
      ) : null}
    </Group>
  );
}

const grouped = (amount: number): string => amount.toLocaleString('ru-RU').replace(/\s/gu, ' ');

/** Фильтр считает тысячами. В рублях «250» — это уже тысячи, в другой валюте сумма всегда полная. */
export function thousandsOf(amount: number, currency: MoneyCurrency): number {
  return (currency === 'RUB' || currency === 'ORIG') && amount < 10_000 ? amount : amount / 1000;
}

function Money({ filters, currency, onChange, onCurrency }: FilterSheetProps) {
  const id = useId();
  const [text, setText] = useState(filters.moneyFrom === null ? '' : grouped(filters.moneyFrom * 1000));
  const [bad, setBad] = useState(false);
  const edit = (value: string) => {
    setText(value);
    const digits = value.replace(/\s/gu, '');
    const valid = /^\d*$/u.test(digits);
    setBad(!valid);
    if (!valid) return;
    onChange({ ...filters, moneyFrom: digits === '' ? null : thousandsOf(Number(digits), currency) });
  };
  // «250» в рублях и в долларах — разные суммы: смена валюты перечитывает введённое.
  const pick = (next: MoneyCurrency) => {
    onCurrency(next);
    const digits = text.replace(/\s/gu, '');
    if (/^\d+$/u.test(digits)) onChange({ ...filters, moneyFrom: thousandsOf(Number(digits), next) });
  };
  // «Сбросить фильтры» при открытом листе очищает и поле.
  useEffect(() => {
    if (filters.moneyFrom !== null) return;
    setText('');
    setBad(false);
  }, [filters.moneyFrom]);
  return (
    <div className="vw-grp">
      <label htmlFor={id}>Деньги от, в месяц</label>
      <div className="vw-pay">
        <input id={id} className="vw-input" inputMode="numeric" value={text} aria-invalid={bad || undefined} onChange={(event) => edit(event.target.value)} />
        <select className="vw-input" aria-label="Валюта" value={currency} onChange={(event) => pick(event.target.value as MoneyCurrency)}>
          {CURRENCY_OPTIONS.map((option) => (
            <option key={option.code} value={option.code}>
              {option.code === 'ORIG' ? option.label.toLowerCase() : option.label}
            </option>
          ))}
        </select>
      </div>
      {bad ? (
        <p className="va-err" role="alert">
          <Icon name="warn" />
          Введите число
        </p>
      ) : null}
      <Link className="btn is-quiet vw-cond" to={conditionsPath()}>
        Открыть условия поиска
      </Link>
    </div>
  );
}

/** Содержимое широкого листа фильтров (g15). */
export function WideSheetBody(props: FilterSheetProps) {
  const { filters, onChange, sort, onSetSort } = props;
  return (
    <div className="vt-sheet-body vw-sheet-b">
      <Group title="Сначала">
        <div className="vw-chips">
          {SORTS.map((entry) => (
            <Chip key={entry.label} pressed={sort.key === entry.sort.key && sort.dir === entry.sort.dir} onClick={() => onSetSort(entry.sort)}>
              {entry.label}
            </Chip>
          ))}
        </div>
      </Group>
      <Where {...props} />
      <Roles {...props} />
      <Group title="Формат">
        <div className="vw-chips">
          {FORMATS.map((format) => (
            <Chip key={format.id} pressed={filters.formats.includes(format.id)} onClick={() => onChange({ ...filters, formats: toggleValue(filters.formats, format.id) })}>
              {format.label}
            </Chip>
          ))}
        </div>
      </Group>
      <Money {...props} />
      <Group title="Опубликована">
        <div className="vw-chips">
          {DATES.map((date) => (
            <Chip key={date.id} pressed={filters.date === date.id} onClick={() => onChange({ ...filters, date: filters.date === date.id ? 'any' : date.id })}>
              {date.label}
            </Chip>
          ))}
        </div>
      </Group>
      <Group title="Скрыть">
        <label className="vw-check">
          <input type="checkbox" checked={filters.hideApplied === true} onChange={(event) => onChange({ ...filters, hideApplied: event.target.checked })} />
          Где уже откликнулись
        </label>
        <label className="vw-check">
          <input type="checkbox" checked={props.hiddenMuted} onChange={(event) => props.onMuteHidden(event.target.checked)} />
          Скрытые мной
        </label>
      </Group>
    </div>
  );
}
