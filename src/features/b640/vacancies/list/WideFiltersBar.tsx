import type { RoleTitlesRu } from '../../career/roleLabel';
import { Icon } from '../../kit';
import type { MoneyCurrency } from '../format';
import { currencySymbol, dateLabel, formatLabel, hasChosen, type ListFilters } from './filterModel';
import { RelocationHelpChip } from './relocationCondition';
import { inline } from './wideModel';

export interface WideBarProps {
  /** «Вакансии по роли» (g05): чипы без крестиков, «Все фильтры» последним. */
  readonly linked?: boolean;
  readonly filters: ListFilters;
  readonly currency: MoneyCurrency;
  readonly roleTitlesRu?: RoleTitlesRu | undefined;
  readonly sheetOpen: boolean;
  readonly onChange: (filters: ListFilters) => void;
  readonly onOpenSheet: () => void;
  readonly onReset: () => void;
  /** Включено условие профиля о переезде (B839): чип с крестиком, и на g05 тоже. */
  readonly onDropRelocationHelp?: (() => void) | undefined;
}

const WHERE_WORDS = { ru: 'в России', remote: 'удалённо', abroad: 'за рубежом' } as const;

/** «Москва, удалённо из России» — всё, что выбрано в «Где работать». */
export function whereLabel(filters: ListFilters): string {
  const remote = filters.where?.includes('remote') || filters.locations.includes('Удалённо');
  const from = filters.remoteFrom === 'ru' ? ' из России' : filters.remoteFrom === 'any' ? ' из любой страны' : '';
  const parts = [
    ...filters.locations.filter((place) => place !== 'Удалённо'),
    ...(filters.where ?? []).filter((id) => id !== 'remote').map((id) => WHERE_WORDS[id]),
    ...(remote || from ? [`${WHERE_WORDS.remote}${from}`] : []),
    ...(filters.reloc ? ['с переездом'] : []),
  ];
  const text = parts.join(', ');
  return text ? text[0]!.toLocaleUpperCase('ru-RU') + text.slice(1) : '';
}

const WEEK = '7';

interface ChipDef {
  readonly key: string;
  readonly label: string;
  readonly drop: string;
  readonly without: ListFilters;
}

function chosenChips(filters: ListFilters, currency: MoneyCurrency): readonly ChipDef[] {
  const chips: ChipDef[] = [];
  if (filters.roles.length > 0) {
    chips.push({
      key: 'roles',
      label: `Роли · ${filters.roles.length}`,
      drop: 'Роли',
      without: { ...filters, roles: [] },
    });
  }
  const where = whereLabel(filters);
  if (where) {
    const without = { ...filters, locations: [], where: [], remoteFrom: undefined, reloc: false };
    chips.push({ key: 'where', label: `Где: ${where}`, drop: 'Где', without });
  }
  if (filters.formats.length > 0) {
    const label = `Формат: ${filters.formats.map((id) => inline(formatLabel(id))).join(', ')}`;
    chips.push({ key: 'formats', label, drop: 'Формат', without: { ...filters, formats: [] } });
  }
  if (filters.moneyFrom !== null) {
    const label = `От ${filters.moneyFrom} тыс. ${currencySymbol(currency)}`;
    chips.push({ key: 'money', label, drop: label, without: { ...filters, moneyFrom: null } });
  }
  if (filters.date !== 'any' && filters.date !== WEEK) {
    const label = `Дата: ${dateLabel(filters.date)}`;
    chips.push({ key: 'date', label, drop: label, without: { ...filters, date: 'any' } });
  }
  if (filters.hideApplied) {
    chips.push({
      key: 'applied',
      label: 'Без откликов',
      drop: 'Без откликов',
      without: { ...filters, hideApplied: false },
    });
  }
  return chips;
}

/** Панель подборки (g14): «Все фильтры», чипы выбранного, «За неделю», «Сбросить всё». */
export function WideFiltersBar(props: WideBarProps) {
  const { filters, onChange } = props;
  const week = filters.date === WEEK;
  const linked = props.linked === true;
  const all = (
    <button className="vw-chip" type="button" aria-haspopup="dialog" aria-expanded={props.sheetOpen} onClick={props.onOpenSheet}>
      <Icon name="sliders" />
      Все фильтры
    </button>
  );
  return (
    <div className="vt-fbar vw-fbar" role="group" aria-label="Фильтры вакансий">
      {linked ? null : all}
      {chosenChips(filters, props.currency).map((chip) => (
        <span className={`vw-chip is-x${linked ? ' is-plain' : ''}`} key={chip.key}>
          <button type="button" aria-haspopup="dialog" onClick={props.onOpenSheet}>
            {chip.label}
          </button>
          {linked ? null : (
            <button className="vw-cx" type="button" aria-label={`Убрать: ${chip.drop}`} onClick={() => onChange(chip.without)}>
              <Icon name="close" />
            </button>
          )}
        </span>
      ))}
      {props.onDropRelocationHelp ? <RelocationHelpChip onDrop={props.onDropRelocationHelp} /> : null}
      <button className="vw-chip" type="button" aria-pressed={week} onClick={() => onChange({ ...filters, date: week ? 'any' : WEEK })}>
        За неделю
      </button>
      {linked ? all : null}
      {!linked && hasChosen(filters) ? (
        <button className="btn is-quiet" type="button" onClick={props.onReset}>
          Сбросить всё
        </button>
      ) : null}
    </div>
  );
}
