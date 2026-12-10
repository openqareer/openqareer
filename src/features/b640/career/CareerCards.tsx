import { useState, type ReactNode } from 'react';
import { Icon, Link, useToast, type IconName } from '../kit';
import { buildNodePath } from '../routes';
import { BlockSkeleton } from '../today/parts';
import { useLoad } from '../today/useLoad';
import { SECTION_CACHE_KEYS } from '../../shell/sectionCache';
import { loadSkillStrip, loadSkillStripFirst, type SkillStripData } from './careerApi';
import { loadConditions } from './conditionsApi';
import { skillStripText } from './rolesModel';
import { conditionRows } from './conditionsModel';
import { conditionsPath } from './careerPaths';
import { skillCheckPath } from './skillCheckModel';
import { useNarrowScreen } from './useNarrowScreen';

const STORAGE_KEY = 'openqareer.b640.career.skill-strip-hidden';
const SUMMARY_FIELDS = ['geo', 'salary', 'format'] as const;

function readHidden(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function writeHidden(hidden: boolean): void {
  try {
    if (hidden) window.localStorage.setItem(STORAGE_KEY, '1');
    else window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Хранилище закрыто: предложение скрыто до перезагрузки страницы.
  }
}

/** «Москва и удалённо · от 250 000 ₽ · гибрид»: заданные условия одной строкой. */
function summaryText(conditions: Parameters<typeof conditionRows>[0]): string {
  const parts = conditionRows(conditions)
    .filter((row) => SUMMARY_FIELDS.some((field) => field === row.field) && row.value !== null)
    .map((row) => row.value);
  return parts.length > 0 ? parts.join(' · ') : 'Условия не заданы';
}

export function ConditionsSummary() {
  const load = useLoad(loadConditions);
  if (load.state === 'loading') return <BlockSkeleton label="Загружаем условия" rows={1} />;
  if (load.state === 'error') return null;
  return <p className="cr-sum">{summaryText(load.data.conditions)}</p>;
}

/** Строка-ссылка группы на 390: значок, текст, «›»; нажимается целиком. */
function CellLink({
  to,
  icon,
  children,
}: {
  readonly to: string;
  readonly icon: IconName;
  readonly children: ReactNode;
}) {
  return (
    <li>
      <Link className="cr-cell" to={to}>
        <Icon name={icon} className="cr-cell-i" />
        <span className="cr-cell-t">{children}</span>
        <Icon name="right" className="cr-cell-go" />
      </Link>
    </li>
  );
}

/** B839 (390): две строки макета. Условия не прочитались — строка всё равно ведёт к ним. */
function ConditionsCells() {
  const load = useLoad(loadConditions);
  return (
    <section className="card cr-card" aria-labelledby="cond-title">
      <div className="cr-sec-h">
        <h2 id="cond-title">Условия поиска</h2>
      </div>
      <ul className="cr-cells">
        <CellLink to={conditionsPath()} icon="sliders">
          {load.state === 'loading' ? (
            <span className="ls-bar" role="status" aria-label="Загружаем условия" />
          ) : load.state === 'ready' ? (
            // Сумма не рвётся по разрядам при переносе строки.
            summaryText(load.data.conditions).replace(/(\d) (?=\d|₽)/gu, '$1\u00A0')
          ) : (
            'Изменить условия'
          )}
        </CellLink>
        <CellLink to={buildNodePath('c06')} icon="globe">
          Другой город или страна
          <small>Где ваша роль нужна и как переехать</small>
        </CellLink>
      </ul>
    </section>
  );
}

/** v2 (К3): «Условия поиска» с переходом в «Релокацию» — отдельной вкладки у неё больше нет. */
export function ConditionsCard() {
  const narrow = useNarrowScreen();
  if (narrow) return <ConditionsCells />;
  return (
    <section className="card cr-card" aria-labelledby="cond-title">
      <div className="cr-sec-h">
        <h2 id="cond-title">Условия поиска</h2>
        <Link className="btn is-quiet" to={conditionsPath()}>
          Изменить
        </Link>
      </div>
      <ConditionsSummary />
      <div className="cr-row-line">
        <div className="cr-grow">
          <b>Другой город или страна</b>
          <span className="cr-s">Где ваша роль нужна и как переехать</span>
        </div>
        <Link className="btn is-quiet" to={buildNodePath('c06')}>
          Релокация
        </Link>
      </div>
    </section>
  );
}

/** Крестик: предложение скрыто, «Отменить» в уведомлении возвращает. */
function hideSuggestion(
  setHidden: (hidden: boolean) => void,
  toast: ReturnType<typeof useToast>,
): void {
  const set = (hidden: boolean) => {
    writeHidden(hidden);
    setHidden(hidden);
  };
  set(true);
  toast.show({ text: 'Предложение скрыто', undo: { label: 'Отменить', onUndo: () => set(false) } });
}

/** Пока роли читаются, число вопросов не спрашиваем (B792). */
const waitForRoles = (): Promise<never> => new Promise<never>(() => undefined);

/** Число вопросов: широкий экран ищет готовую роль среди всех, 390 читает только первую. */
function useSkillStrip(waiting: boolean, narrow: boolean): SkillStripData | null {
  const loader = narrow ? loadSkillStripFirst : loadSkillStrip;
  const strip = useLoad(waiting ? waitForRoles : loader, SECTION_CACHE_KEYS.careerSkills);
  return strip.state === 'ready' ? strip.data : null;
}

function SkillsHead({ onHide }: { readonly onHide: () => void }) {
  return (
    <div className="cr-sec-h">
      <h2 id="skill-title">Проверка навыков</h2>
      <span className="cr-sec-r">
        <span>по желанию</span>
        <button
          className="icon-btn sk-x"
          type="button"
          aria-label="Скрыть предложение"
          onClick={onHide}
        >
          <Icon name="close" />
        </button>
      </span>
    </div>
  );
}

/**
 * v2 (К3): «Проверка навыков · по желанию»; крестик скрывает предложение, «Отменить» возвращает.
 * Карточка видна с первого кадра: число вопросов дописывается после чтения.
 */
export function SkillsCard({
  role,
  waiting = false,
}: {
  readonly role?: string;
  readonly waiting?: boolean;
}) {
  const [hidden, setHidden] = useState(readHidden);
  const toast = useToast();
  const narrow = useNarrowScreen();
  const ready = useSkillStrip(waiting, narrow);
  if (hidden) return null;

  const path = skillCheckPath(ready?.role ?? role);
  const text = `${skillStripText(ready?.questions ?? 0)} Подтверждённые навыки работодатель увидит в вашем резюме.`;

  return (
    <section className="card cr-card sk-strip" aria-labelledby="skill-title">
      <SkillsHead onHide={() => hideSuggestion(setHidden, toast)} />
      {narrow ? (
        <ul className="cr-cells">
          <CellLink to={path} icon="checkc">
            {text}
          </CellLink>
        </ul>
      ) : (
        <>
          <p className="cr-sum">{text}</p>
          <div className="cr-form-act">
            <Link className="btn is-quiet" to={path}>
              Проверить навыки
            </Link>
          </div>
        </>
      )}
    </section>
  );
}
