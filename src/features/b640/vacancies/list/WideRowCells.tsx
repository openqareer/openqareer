import { BookmarkSimple } from '@phosphor-icons/react';
import type { MatchedVacancyItem } from '../../../coach/cabinetTypes';
import { vacancyFitMark } from '../../../vacancies/vacancyFitModel';
import { Icon, Link } from '../../kit';
import { buildNodePath } from '../../routes';
import { fitTierWord, isoRowDate, rowFormat, rowGeo } from '../format';
import { appliedOn, isSaved } from '../vacancyLinks';
import { RowMenu } from './RowMenu';
import { fitTicks, noFitLines, wideDate } from './wideModel';
import { CompanyName, type RowEnv, type VacancyRowProps } from './VacancyRow';

/** Ячейка «Вакансия» (g14): название ведёт в карточку, под ним компания и метки. */
export function WideRole({ item, application, wanted, pick }: VacancyRowProps) {
  const { cluster } = item;
  const applied = appliedOn(application);
  const appliedAt = application?.appliedAt ? isoRowDate(application.appliedAt) : '';
  return (
    <td className="vt-c vt-role">
      <div className="vw-rl">
        {pick ? <input className="vz-ck" type="checkbox" checked={pick.checked} aria-label={`Скрыть: ${cluster.canonicalTitle}, ${cluster.canonicalCompany ?? ''}`} onChange={pick.onToggle} /> : null}
        <div className="vw-rt">
          <h3>
            <Link to={buildNodePath('v04', { vacancyId: cluster.id })} title={cluster.canonicalTitle}>
              {cluster.canonicalTitle}
            </Link>
          </h3>
          <div className="vw-co">
            <CompanyName name={cluster.canonicalCompany} />
          </div>
          {applied || wanted || pick ? (
            <div className="vw-meta">
              {applied ? (
                <span className="vw-pill">
                  <Icon name="check" />
                  Откликнулись {appliedAt}
                </span>
              ) : null}
              {wanted ? (
                <Link className="vw-pill is-off" to={buildNodePath('o08')}>
                  Хочу в компанию
                </Link>
              ) : null}
              {pick ? <span className="vz-why">{pick.reason}</span> : null}
            </div>
          ) : null}
        </div>
      </div>
    </td>
  );
}

/** Крупный процент с делениями и «по N треб.»; без процента — две строки словами. */
export function WideFit({ item, env }: { item: MatchedVacancyItem; env: RowEnv }) {
  const mark = vacancyFitMark(item.explanation.fitView);
  if (mark.kind === 'number') {
    return (
      <span className="vw-fit">
        <b className={`fit vt-tone is-${mark.tier} num`}>
          {mark.percent}
          <span className="vw-pc"> %</span>
          <span className="vh"> совпадение, {fitTierWord(mark.tier)}</span>
          <span className="vw-lv" aria-hidden="true">
            {[1, 2, 3, 4].map((tick) => (
              <i key={tick} className={tick <= fitTicks(mark.percent) ? 'on' : ''} />
            ))}
          </span>
        </b>
        <small>{mark.caption}</small>
      </span>
    );
  }
  const lines = noFitLines(item);
  const link = env.noRole ? { to: buildNodePath('s10'), text: 'Выберите роль' } : lines.title === 'нет профиля' ? { to: buildNodePath('p04'), text: lines.hint } : null;
  return (
    <span className="vw-fit is-none">
      <b>{lines.title}</b>
      <small>{link ? <Link to={link.to}>{link.text}</Link> : lines.hint}</small>
    </span>
  );
}

export function WideGeo({ item }: { item: MatchedVacancyItem }) {
  const geo = rowGeo(item);
  const [place, ...scope] = geo.split(' · ');
  const format = rowFormat(item);
  const sub = scope.length > 0 ? scope.join(' · ') : format.toLowerCase() === geo.toLowerCase() ? '' : format.toLowerCase();
  return (
    <>
      {place}
      {sub ? <small>{sub}</small> : null}
      {item.cluster.companyFeatures?.relocation ? <span className="vw-reloc">помогают с переездом</span> : null}
    </>
  );
}

export function WideDateCell({ item }: { item: MatchedVacancyItem }) {
  return <>{wideDate(item)}</>;
}

/** «Сохранить», «Ещё», «Раскрыть» (g14); «Не подходит» живёт в раскрытой строке. */
export function WideActions(props: VacancyRowProps) {
  const { item, application, menuView, open } = props;
  const { cluster } = item;
  const name = `${cluster.canonicalTitle}, ${cluster.canonicalCompany ?? ''}`;
  const saved = isSaved(application);
  const menuId = `va-m-${cluster.id}`;
  const saveName = `${saved ? 'Убрать из сохранённых' : 'Сохранить'}: ${name}`;
  return (
    <div className={`va vw-acts${menuView ? ' has-m' : ''}`} role="group" aria-label={`Действия: ${name}`}>
      <button
        className="vw-ib vw-save"
        type="button"
        aria-pressed={saved}
        aria-label={saveName}
        title={saved ? 'Убрать из сохранённых' : 'Сохранить вакансию'}
        onClick={props.onToggleSaved}
      >
        <BookmarkSimple className="ico" weight={saved ? 'fill' : 'regular'} aria-hidden="true" />
      </button>
      <button
        className="vw-ib va-more"
        type="button"
        aria-label={`Ещё: не подходит, скрыть, поделиться. ${name}`}
        title="Ещё действия"
        aria-expanded={menuView !== null}
        aria-controls={menuView ? menuId : undefined}
        onClick={() => (menuView ? props.onCloseMenu() : props.onMenu('list'))}
      >
        <Icon name="more" />
      </button>
      <button
        className={`vw-ib vw-toggle${open ? ' is-open' : ''}`}
        type="button"
        aria-expanded={open}
        aria-controls={open ? `vacancy-details-${cluster.id}` : undefined}
        aria-label={`${open ? 'Свернуть' : 'Раскрыть'}: ${name}`}
        onClick={props.onToggleOpen}
      >
        <Icon name="down" />
      </button>
      {menuView ? <RowMenu key={menuView} item={item} initialView={menuView} actions={props.menuActions} onClose={props.onCloseMenu} /> : null}
    </div>
  );
}
