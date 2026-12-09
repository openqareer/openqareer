import { useState } from 'react';
import { pluralRu } from '../../../../shared/pluralRu';
import { Icon, Link } from '../kit';
import { useShell } from '../shell/ShellContext';
import { ConditionsSummary } from './CareerCards';
import { conditionsPath } from './careerPaths';
import { OwnRole } from './OwnRole';
import { roleKey, type RolePick } from './useRolePick';
import type { RoleRow } from './rolesModel';

const REST_SHOWN = 2;

/** Макет g11: «Выбрано N роли» и «Смотреть вакансии» под карточками. */
export function DeskPickBar({ pick }: { readonly pick: RolePick }) {
  const busy = pick.state === 'busy';
  return (
    <div className="cr-pick-bar cr-d-only cr-d-bar">
      <span className="num">
        Выбрано {pluralRu(pick.selected.length, ['роль', 'роли', 'ролей'])}
      </span>
      <button
        className="btn is-primary is-lg"
        type="button"
        disabled={pick.selected.length === 0 || busy}
        aria-busy={busy || undefined}
        onClick={() => void pick.search()}
      >
        Смотреть вакансии
      </button>
    </div>
  );
}

/** «Ещё N ролей по вашему профилю»: остальные роли с отметкой «Искать». */
export function DeskRestRoles({
  rows,
  pick,
}: {
  readonly rows: readonly RoleRow[];
  readonly pick: RolePick;
}) {
  const [all, setAll] = useState(false);
  if (rows.length === 0) return null;
  const shown = all ? rows : rows.slice(0, REST_SHOWN);
  const rest = rows.length - shown.length;
  return (
    <section className="card cr-card cr-d-only" aria-labelledby="rest-title">
      <div className="cr-sec-h">
        <h2 id="rest-title">
          Ещё {pluralRu(rows.length, ['роль', 'роли', 'ролей'])} по вашему профилю
        </h2>
      </div>
      <div className="cr-lines">
        {shown.map((row) => (
          <div className="cr-row-line" key={row.id}>
            <div className="cr-grow">
              <b>{row.label}</b>
              {row.wage ? <span className="cr-s num">{row.wage}</span> : null}
            </div>
            <label className="check">
              <input
                type="checkbox"
                aria-label={`Искать в роли «${row.label}»`}
                checked={pick.picked.has(roleKey(row.title))}
                onChange={() => pick.toggle(row.title)}
              />
              Искать
            </label>
          </div>
        ))}
      </div>
      {rest > 0 ? (
        <div className="cr-form-act">
          <button className="btn is-quiet" type="button" onClick={() => setAll(true)}>
            Ещё {pluralRu(rest, ['роль', 'роли', 'ролей'])}
          </button>
        </div>
      ) : null}
    </section>
  );
}

export function DeskConditions() {
  return (
    <section className="card cr-card cr-d-only" aria-label="Условия поиска">
      <div className="cr-row-line cr-flat">
        <div className="cr-grow">
          <b>Условия поиска</b>
          <ConditionsSummary />
        </div>
        <Link className="btn is-quiet" to={conditionsPath()}>
          Изменить условия
        </Link>
      </div>
    </section>
  );
}

export function DeskMore({ onAdded }: { readonly onAdded: () => void }) {
  const { openConsultant } = useShell();
  return (
    <div className="cr-more cr-d-only">
      <div>
        <b>Не можете выбрать?</b>
        <span>Поможет выбрать роль за пару вопросов</span>
        <button className="btn is-quiet" type="button" onClick={() => openConsultant()}>
          <Icon name="chat" />
          Спросить
        </button>
      </div>
      <div>
        <b>Нет вашей роли?</b>
        <span>Назовите её, посчитаем так же</span>
        <OwnRole onAdded={onAdded} />
      </div>
    </div>
  );
}
