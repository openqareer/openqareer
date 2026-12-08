import type { MatchedPool } from '../../../vacancies/useMatchedPool';
import { Icon, InfoTip, Link } from '../../kit';
import { buildNodePath } from '../../routes';
import type { VacancyLinks } from '../vacancyLinks';
import { PAGE_SIZE, footOf } from './sortModel';
import { useWideList } from './useWideList';

export const FIT_TIP = 'Совпадение требований вакансии с подтверждённым опытом профиля.';

/** Конец фразы в карточке ошибки на широком экране. */
const dot = (wide: boolean): string => (wide ? '.' : '');

/** Сбой чтения подборки или отметок: строка с «Повторить» на месте, введённое не теряется. */
export function LoadErrors({ pool, links, poolFailed, poolText = 'Подборка не обновилась' }: { pool: MatchedPool; links: VacancyLinks; poolFailed: boolean; poolText?: string }) {
  const wide = useWideList();
  const retry = wide ? 'btn is-line' : 'row-act';
  const marks = wide ? 'Отметки «сохранено» и «откликнулись»' : 'Отметки «сохранено» и «откликнулся»';
  return (
    <>
      {poolFailed ? (
        <div className="vl-err" role="alert">
          <Icon name="warn" />
          <span>
            {poolText}
            {dot(wide)}
          </span>
          <button className={retry} type="button" onClick={() => pool.refresh?.()}>
            <Icon name="refresh" />
            Повторить
          </button>
        </div>
      ) : null}
      {links.failed ? (
        <div className="vl-err" role="alert">
          <Icon name="warn" />
          <span>
            {marks} не загрузились
            {dot(wide)}
          </span>
          <button className={retry} type="button" onClick={links.reload}>
            <Icon name="refresh" />
            Повторить
          </button>
        </div>
      ) : null}
    </>
  );
}

export function LoadingLine({ text = 'Загружаем подборку…' }: { text?: string }) {
  const wide = useWideList();
  if (!wide) {
    return (
      <p className="ls-state" role="status">
        {text}
      </p>
    );
  }
  return (
    <div className="ls-state vw-card vw-loading" role="status" aria-busy="true">
      <p>{text.replace(/…$/u, '')}</p>
      {text.startsWith('Загружаем') ? (
        <span className="vw-skel" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
      ) : null}
    </div>
  );
}

export function CountTitle({ count, word, tip }: { count: number; word: string; tip?: boolean }) {
  return (
    <h2 id="list-title" className="vl-count">
      <span className="num">{count}</span>
      <span className="vl-word"> {word}</span>
      {tip ? <InfoTip label="Как посчитано" text={FIT_TIP} /> : null}
    </h2>
  );
}

/** Подвал «Показать ещё»; `total` равен `null`, когда остаток неизвестен: кнопка без числа. */
export function MoreFoot({ total, shown, onMore }: { total: number | null; shown: number; onMore: () => void }) {
  const foot = total === null ? { step: PAGE_SIZE, left: null } : footOf(total, shown);
  if (!foot) return null;
  return (
    <div className="vl-foot">
      <button className="btn" type="button" onClick={onMore}>
        <Icon name="down" />
        <span>
          Показать ещё {foot.step}
          {foot.left === null ? null : (
            <>
              {' '}
              · осталось <span className="num">{foot.left}</span>
            </>
          )}
        </span>
      </button>
    </div>
  );
}

/** Полоса над списком: пустой профиль (p04) или роль не выбрана (s10). */
export function GapStrip({ kind }: { kind: 'profile' | 'role' }) {
  const profile = kind === 'profile';
  const wide = useWideList();
  if (wide && !profile) {
    return (
      <section className="vw-card vw-state sk-strip" aria-label="Роль не выбрана">
        <b>Выберите роль, и посчитаем совпадение</b>
        <p>Пока показываем вакансии по опыту без процента</p>
        <Link className="btn is-line" to={buildNodePath('s10')}>
          Выбрать роль
        </Link>
      </section>
    );
  }
  return (
    <section className="gap-strip sk-strip" aria-label={profile ? 'Профиль пуст' : 'Роль не выбрана'}>
      <p>{profile ? 'Опыта в профиле нет' : 'Роль поиска не выбрана'}</p>
      <Link className={profile ? 'btn' : 'btn is-primary'} to={buildNodePath(profile ? 'p04' : 's10')}>
        <Icon name={profile ? 'plus' : 'target'} />
        {profile ? 'Добавить опыт' : 'Выбрать роль'}
      </Link>
    </section>
  );
}

export function EmptyByFilters({ blockers, onRemove, onReset, onDropCondition }: { blockers: ReadonlyArray<{ readonly kind: string; readonly label: string }>; onRemove: (kind: string) => void; onReset: () => void; onDropCondition?: (() => void) | undefined }) {
  const wide = useWideList();
  return (
    <div className="vl-empty" role="status">
      <p className="vl-empty-t">По фильтрам ничего</p>
      <div className="vl-empty-a">
        {blockers.map((blocker) => (
          <button key={blocker.kind} className="btn" type="button" onClick={() => onRemove(blocker.kind)}>
            {wide ? null : <Icon name="close" />}
            Снять: {blocker.label}
          </button>
        ))}
        {onDropCondition ? (
          <button className="btn" type="button" onClick={onDropCondition}>
            {wide ? null : <Icon name="close" />}
            Снять условие
          </button>
        ) : null}
        <button className={wide ? 'btn is-quiet' : 'btn is-primary'} type="button" onClick={onReset}>
          {wide ? null : <Icon name="close" />}
          Снять все фильтры
        </button>
      </div>
    </div>
  );
}

/** Сбой серверной сортировки: строка на месте таблицы, прочитанные порции остаются. */
export function SortError({ onRetry }: { onRetry: () => void }) {
  const wide = useWideList();
  return (
    <div className="vl-err" role="alert">
      <Icon name="warn" />
      <span>Подборка не отсортировалась{dot(wide)}</span>
      <button className={wide ? 'btn is-line' : 'row-act'} type="button" onClick={onRetry}>
        <Icon name="refresh" />
        Повторить
      </button>
    </div>
  );
}
