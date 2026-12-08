import { useEffect, useRef, useState, type ReactNode } from 'react';
import { searchGeoPlaces, type GeoPlace } from '../../../../shared/geo/geoDirectory';
import type { ConditionPlaceCounts } from '../../../../shared/matchedVacancyFacets';
import { retryGeoDirectory, useGeoDirectory } from '../../geo/useGeoDirectory';
import { Icon, type IconName } from '../kit';
import { vacanciesWord } from '../vacancies/format';
import { ConditionsError } from './ConditionsStates';
import * as places from './conditionsPlaces';
import type { PlaceChip, WhereDraft } from './conditionsPlaces';

const FOUND = 6;

interface WhereProps {
  readonly where: WhereDraft;
  readonly facets: ConditionPlaceCounts | undefined;
  readonly onChange: (next: WhereDraft) => void;
}

function Tile(props: {
  readonly icon: IconName;
  readonly label: string;
  readonly pressed: boolean;
  readonly count: number | undefined;
  readonly onClick: () => void;
}) {
  return (
    <button className="cc-wt" type="button" aria-pressed={props.pressed} onClick={props.onClick}>
      <Icon name={props.icon} />
      <span className="cc-wt-t">{props.label}</span>
      <span className="cc-wt-n">
        {props.count === undefined ? null : `${props.count} ${vacanciesWord(props.count)}`}
      </span>
      <span className="cc-wt-c">{props.pressed ? <Icon name="check" /> : null}</span>
    </button>
  );
}

function Chip(props: {
  readonly pressed: boolean;
  readonly label: string;
  readonly count?: number | undefined;
  readonly flag?: string | undefined;
  readonly onClick: () => void;
}) {
  return (
    <button className="chip" type="button" aria-pressed={props.pressed} onClick={props.onClick}>
      {props.pressed ? <Icon name="check" /> : null}
      {props.flag ? <span className={`cc-flag is-${props.flag}`} aria-hidden="true" /> : null}
      {props.label}
      {props.count === undefined ? null : <span className="cc-cn">{props.count}</span>}
    </button>
  );
}

interface PlaceGroupProps {
  readonly title: string;
  readonly add: string;
  readonly kind: (place: GeoPlace) => boolean;
  readonly chips: readonly PlaceChip[];
  readonly where: WhereDraft;
  readonly onChange: (next: WhereDraft) => void;
  /** Своя строка между подписью и чипами мест. */
  readonly lead?: ReactNode;
}

/** Поиск по справочнику мест: раскрывается кнопкой «+ Город» или «+ Страна». */
function PlaceSearch(props: PlaceGroupProps & { readonly onDone: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  useEffect(() => input.current?.focus(), []);
  const found = query.trim()
    ? searchGeoPlaces(query.trim(), FOUND * 3)
        .filter((place) => props.kind(place) && !props.where.locations.includes(place.value))
        .slice(0, FOUND)
    : [];
  const pick = (value: string) => {
    props.onChange(places.addPlace(props.where, value));
    props.onDone();
  };
  return (
    <>
      <input
        ref={input}
        className="cc-input"
        type="search"
        aria-label={`Найти: ${props.add.toLocaleLowerCase('ru')}`}
        autoComplete="off"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        // Enter в поиске не сохраняет всю форму.
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.preventDefault();
        }}
      />
      {found.length > 0 ? (
        <div className="chips" role="group" aria-label="Найденные места">
          {found.map((place) => (
            <button
              className="chip is-add"
              type="button"
              key={place.value}
              onClick={() => pick(place.value)}
            >
              <Icon name="plus" />
              {place.value}
            </button>
          ))}
        </div>
      ) : null}
    </>
  );
}

/** Чипы городов или стран и «+ …». */
function PlaceGroup(props: PlaceGroupProps) {
  const [adding, setAdding] = useState(false);
  return (
    <>
      <span className="cc-wp-l">{props.title}</span>
      {props.lead}
      <div className="chips" role="group" aria-label={props.title}>
        {props.chips.map((chip) => (
          <Chip
            key={chip.value}
            label={chip.label}
            count={chip.count}
            flag={chip.code}
            pressed={props.where.locations.includes(chip.value)}
            onClick={() => props.onChange(places.togglePlace(props.where, chip.value))}
          />
        ))}
        <button
          className="chip is-add"
          type="button"
          aria-expanded={adding}
          onClick={() => setAdding(!adding)}
        >
          <Icon name="plus" />
          {props.add}
        </button>
      </div>
      {adding ? <PlaceSearch {...props} onDone={() => setAdding(false)} /> : null}
    </>
  );
}

function Tiles({ where, facets, onChange }: WhereProps) {
  const suggested = places.countryChips(where, facets).map((chip) => chip.value);
  const side = (id: places.Side) => ({
    pressed: places.isSideOn(where, id),
    count: places.sideCount(facets, id),
    onClick: () => onChange(places.toggleSide(where, id, suggested)),
  });
  return (
    <div className="cc-wts">
      <Tile icon="pin" label="В России" {...side('ru')} />
      <Tile
        icon="devices"
        label="Удалённо"
        pressed={places.isRemoteOn(where)}
        count={places.remoteCount(facets)}
        onClick={() => onChange(places.toggleRemote(where))}
      />
      <Tile icon="plane" label="За рубежом" {...side('abroad')} />
    </div>
  );
}

function RemoteFromChips({ where, facets, onChange }: WhereProps) {
  const title = 'Удалённо, откуда работаете';
  return (
    <>
      <span className="cc-wp-l">{title}</span>
      <div className="chips" role="group" aria-label={title}>
        {(['ru', 'any'] as const).map((from) => (
          <Chip
            key={from}
            label={from === 'ru' ? 'Из России' : 'Из любой страны'}
            pressed={places.isRemoteFromOn(where, from)}
            count={places.remoteFromCount(facets, from)}
            onClick={() => onChange(places.toggleRemoteFrom(where, from))}
          />
        ))}
        {places.otherRemotePlaces(where).map((label) => (
          <Chip
            key={label}
            label={label}
            pressed={where.locations.includes(label)}
            onClick={() => onChange(places.togglePlace(where, label))}
          />
        ))}
      </div>
    </>
  );
}

function RelocationHelpChip({ where, facets, onChange }: WhereProps) {
  const pressed = where.relocationHelpOnly;
  const count = facets?.relocationHelp;
  return (
    <div className="chips">
      <button
        className="chip is-prop"
        type="button"
        aria-pressed={pressed}
        onClick={() => onChange({ ...where, relocationHelpOnly: !pressed })}
      >
        {pressed ? <Icon name="check" /> : null}
        <Icon name="handshake" className="cc-prop-ico" />
        Только где помогают с переездом
        {count === undefined ? null : <span className="cc-cn">{count}</span>}
      </button>
    </div>
  );
}

/** «Где работать»: три плитки, города, откуда удалённо и страны (макет career-conditions#usloviya). */
export function ConditionsWhere(props: WhereProps) {
  const directory = useGeoDirectory();
  const { where, facets, onChange } = props;
  return (
    <fieldset className="cc-where">
      <legend>
        <h3>Где работать</h3>
      </legend>
      <Tiles {...props} />
      {directory.failed && !directory.ready ? (
        <ConditionsError text="Список городов и стран не загрузился." onRetry={retryGeoDirectory} />
      ) : null}
      <PlaceGroup
        title="Города"
        add="Город"
        kind={(place) => place.kind !== 'country'}
        chips={places.cityChips(where, facets)}
        where={where}
        onChange={onChange}
      />
      <RemoteFromChips {...props} />
      <PlaceGroup
        title="Страны"
        add="Страна"
        kind={(place) => place.kind === 'country'}
        chips={places.countryChips(where, facets)}
        where={where}
        onChange={onChange}
        lead={<RelocationHelpChip {...props} />}
      />
    </fieldset>
  );
}
