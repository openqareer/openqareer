import { useState } from 'react';
import { Icon, Link, useToast } from '../kit';
import { buildNodePath } from '../routes';
import { BlockSkeleton } from '../today/parts';
import { useLoad } from '../today/useLoad';
import { SECTION_CACHE_KEYS } from '../../shell/sectionCache';
import { loadSkillStrip } from './careerApi';
import { loadConditions } from './conditionsApi';
import { skillStripText } from './rolesModel';
import { conditionRows } from './conditionsModel';
import { conditionsPath } from './careerPaths';
import { skillCheckPath } from './skillCheckModel';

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
function ConditionsSummary() {
  const load = useLoad(loadConditions);
  if (load.state === 'loading') return <BlockSkeleton label="Загружаем условия" rows={1} />;
  if (load.state === 'error') return null;
  const parts = conditionRows(load.data.conditions)
    .filter((row) => SUMMARY_FIELDS.some((field) => field === row.field) && row.value !== null)
    .map((row) => row.value);
  return <p className="cr-sum">{parts.length > 0 ? parts.join(' · ') : 'Условия не заданы'}</p>;
}

/** v2 (К3): «Условия поиска» с переходом в «Релокацию» — отдельной вкладки у неё больше нет. */
export function ConditionsCard() {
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
  const strip = useLoad(waiting ? waitForRoles : loadSkillStrip, SECTION_CACHE_KEYS.careerSkills);
  if (hidden) return null;
  const ready = strip.state === 'ready' ? strip.data : null;

  const hide = () => hideSuggestion(setHidden, toast);

  return (
    <section className="card cr-card sk-strip" aria-labelledby="skill-title">
      <div className="cr-sec-h">
        <h2 id="skill-title">Проверка навыков</h2>
        <span className="cr-sec-r">
          <span>по желанию</span>
          <button
            className="icon-btn sk-x"
            type="button"
            aria-label="Скрыть предложение"
            onClick={hide}
          >
            <Icon name="close" />
          </button>
        </span>
      </div>
      <p className="cr-sum">
        {skillStripText(ready?.questions ?? 0)} Подтверждённые навыки работодатель увидит в вашем
        резюме.
      </p>
      <div className="cr-form-act">
        <Link className="btn is-quiet" to={skillCheckPath(ready?.role ?? role)}>
          Проверить навыки
        </Link>
      </div>
    </section>
  );
}
