import { Icon, InfoTip, Link, useToast } from '../../kit';
import { buildNodePath } from '../../routes';
import type { HiddenRow } from '../b640Api';
import { rowGeo, rowMoneyView } from '../format';
import { hiddenNote } from './hiddenModel';
import { PAGE_SIZE } from './sortModel';
import type { HiddenVacancies } from './useHiddenVacancies';
import type { RowEnv } from './VacancyRow';
import { RelocationHelpChip } from './relocationCondition';

/** «Показано 10 из 260 и ваша вакансия» и «Показать ещё 20». */
export function WideFoot(props: { total: number | null; shown: number; own: number; onMore: () => void }) {
  const { total, shown, own, onMore } = props;
  const left = total === null ? null : total - shown;
  if (left !== null && left <= 0) return null;
  const mine = own === 0 ? '' : own === 1 ? ' и ваша вакансия' : ' и ваши вакансии';
  return (
    <div className="vl-foot vw-foot">
      {total === null ? null : (
        <span>
          Показано {shown} из {total}
          {mine}
        </span>
      )}
      <button className="btn" type="button" onClick={onMore}>
        Показать ещё {left === null ? PAGE_SIZE : Math.min(PAGE_SIZE, left)}
      </button>
    </div>
  );
}

function HiddenLine({ item, env, onUnhide }: { item: HiddenRow; env: RowEnv; onUnhide: () => void }) {
  const { cluster } = item;
  const about = [cluster.canonicalCompany, rowGeo(item), rowMoneyView(item, env).text].filter(Boolean).join(' · ');
  return (
    <li className="vw-hid-row">
      <div className="vw-hid-t">
        <b>{cluster.canonicalTitle}</b>
        <span>{about}</span>
      </div>
      <span className="vw-pill is-off">скрыто</span>
      <InfoTip label={`Почему скрыто: ${cluster.canonicalTitle}`} text={hiddenNote(item.hidden)} />
      <button className="btn is-quiet" type="button" onClick={onUnhide}>
        Вернуть в подборку
      </button>
    </li>
  );
}

/** «Скрытые вами · N» под списком (g14). */
export function WideHidden(props: { hidden: HiddenVacancies; env: RowEnv; onUnhide: (id: string) => Promise<void> }) {
  const { hidden } = props;
  const toast = useToast();
  const unhide = (id: string) => {
    props.onUnhide(id).catch(() => toast.show({ text: 'Не удалось вернуть вакансию' }));
  };
  const total = hidden.rows.length + hidden.left;
  const settled = hidden.status === 'ready';
  return (
    <details className="vw-hidden">
      <summary>{settled || total > 0 ? `Скрытые вами · ${total}` : 'Скрытые вами'}</summary>
      {hidden.rows.length > 0 ? (
        <ul>
          {hidden.rows.map((item) => (
            <HiddenLine key={item.cluster.id} item={item} env={props.env} onUnhide={() => unhide(item.cluster.id)} />
          ))}
        </ul>
      ) : null}
      {hidden.status === 'loading' ? (
        <p className="vw-note" role="status">
          Загружаем скрытые
        </p>
      ) : null}
      {hidden.status === 'failed' ? (
        <div className="vl-err" role="alert">
          <Icon name="warn" />
          <span>Скрытые вакансии не загрузились.</span>
          <button className="btn is-line" type="button" onClick={hidden.retry}>
            Повторить
          </button>
        </div>
      ) : null}
      {settled && total === 0 ? <p className="vw-note">Скрытых вакансий нет</p> : null}
      {settled && hidden.left > 0 ? (
        <button className="btn is-line" type="button" onClick={hidden.loadMore}>
          Показать ещё {Math.min(PAGE_SIZE, hidden.left)}
        </button>
      ) : null}
    </details>
  );
}

/** e03: опыта нет — «Все вакансии», приглашение добавить опыт и четыре фильтра. */
export function NoExperienceCard(props: { count: number | null; onFilter: () => void; onDropRelocationHelp?: (() => void) | undefined }) {
  return (
    <section className="vw-card vw-noexp" aria-labelledby="list-title">
      <div className="vw-noexp-h">
        <h2 id="list-title">Все вакансии</h2>
        {props.count === null ? null : <span>{props.count}</span>}
      </div>
      <div className="vw-nudge">
        <div>
          <b>Опыта в профиле нет</b>
          <p>Добавьте опыт, и увидите, какие вакансии вам подходят. Искать по фильтрам можно уже сейчас.</p>
        </div>
        <Link className="btn is-primary vw-lg" to={buildNodePath('p04')}>
          Добавить опыт
        </Link>
      </div>
      <div className="vw-chips">
        {['Все роли', 'Город', 'Формат', 'Деньги'].map((label) => (
          <button key={label} className="vw-chip" type="button" aria-haspopup="dialog" onClick={props.onFilter}>
            {label}
          </button>
        ))}
        {props.onDropRelocationHelp ? <RelocationHelpChip onDrop={props.onDropRelocationHelp} /> : null}
      </div>
    </section>
  );
}

/** g05: «Вакансии по роли» из «Карьеры» — название ролей и «Сменить роли». */
export function RolesHead({ title }: { title: string }) {
  return (
    <div className="vw-sec-h">
      <h2>{title}</h2>
      <Link className="btn is-quiet" to={buildNodePath('s09')}>
        Сменить роли
      </Link>
    </div>
  );
}

export function AllVacancies({ onClick }: { onClick: () => void }) {
  return (
    <div className="vw-all">
      <button className="btn is-quiet" type="button" onClick={onClick}>
        Все вакансии
      </button>
    </div>
  );
}
