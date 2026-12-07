import { useEffect, useState } from 'react';
import type { OwnVacancy, OwnVacancyDetail } from '../../../../../shared/b640OwnVacancy';
import { workFormatLabel } from '../../../../../shared/vacancyWorkFormat';
import { Icon, Link, useIsMobile } from '../../kit';
import { buildNodePath } from '../../routes';
import { isoRowDate, safeHttpUrl, salaryMoneyView, type MoneyOptions } from '../format';
import { getOwnVacancy } from '../ownVacancyApi';
import { OwnRequirements, OwnText } from './OwnDetailParts';
import { OwnMenu } from './OwnMenu';
import { useWideList } from './useWideList';
import { fitTicks } from './wideModel';
import { vacancyFitTier } from '../../../../../shared/vacancyFitPercent';

/** «3 из 5» в колонке совпадения: процента у своей вакансии нет. */
function CoverageCell({ item }: { item: OwnVacancy }) {
  if (item.coverage) {
    return (
      <span className="num">
        {item.coverage.matched} из {item.coverage.total}
        <span className="vh"> требований есть в профиле</span>
      </span>
    );
  }
  if (item.comparing) {
    return (
      <span className="vt-counting">
        <Icon name="hourglass" />
        считаем
      </span>
    );
  }
  return <span className="num">—</span>;
}

function useDetail(id: string): OwnVacancyDetail | null | 'failed' {
  const [detail, setDetail] = useState<OwnVacancyDetail | null | 'failed'>(null);
  useEffect(() => {
    const controller = new AbortController();
    getOwnVacancy(id, controller.signal).then(setDetail, () => {
      if (!controller.signal.aborted) setDetail('failed');
    });
    return () => controller.abort();
  }, [id]);
  return detail;
}

function OwnDetailBody({ detail }: { detail: OwnVacancyDetail }) {
  const url = safeHttpUrl(detail.url);
  return (
    <>
      <p className="v4-one">Сравнение с одной вакансией — не оценка рынка</p>
      <OwnRequirements fit={detail.fit} />
      <OwnText text={detail.text} />
      {url ? (
        <a className="row-act vs-open" href={url} target="_blank" rel="noopener noreferrer" aria-label="Открыть на сайте">
          <Icon name="out" />
          <span className="vs-open-t">Открыть на сайте</span>
        </a>
      ) : null}
      <Link className="row-act vs-open" to={buildNodePath('v04', { vacancyId: detail.id })} aria-label="Открыть полностью">
        <Icon name="right" />
        <span className="vs-open-t">Открыть полностью</span>
      </Link>
    </>
  );
}

function OwnDetail({ item }: { item: OwnVacancy }) {
  const detail = useDetail(item.id);
  return (
    <tr className="vt-detail-row">
      <td colSpan={8}>
        <section className="vd vs" id={`vacancy-details-${item.id}`} aria-label={`Ваша вакансия: ${item.title}`}>
          {detail === null ? (
            <p className="va-add-st" role="status" aria-busy="true">
              <Icon name="hourglass" />
              Загружаем…
            </p>
          ) : detail === 'failed' ? (
            <p className="va-add-st" role="alert">
              Не удалось открыть вакансию
            </p>
          ) : (
            <OwnDetailBody detail={detail} />
          )}
        </section>
      </td>
    </tr>
  );
}

/** B676: деньги своей вакансии — тем же правилом, что у строк подборки (в месяц, в валюте списка). */
function OwnMoney({ item, money }: { item: OwnVacancy; money: MoneyOptions }) {
  const view = salaryMoneyView(item.salary ?? undefined, money);
  const unset = item.salary?.from === undefined && item.salary?.to === undefined;
  return (
    <span className={`vt-main num${unset ? ' is-none' : ''}`} title={view.title}>
      {view.amount ?? view.text}
      {view.unit ? <span className="vt-cur"> {view.unit}</span> : null}
    </span>
  );
}

interface OwnRowProps {
  readonly item: OwnVacancy;
  readonly money: MoneyOptions;
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly onRemove: () => void;
  /** Окно «…» на 390 (B676): одно на список, как у строк подборки. */
  readonly menuOpen: boolean;
  readonly onMenu: (open: boolean) => void;
}

function OwnRow(props: OwnRowProps) {
  const wide = useWideList();
  return wide ? <WideOwnRow {...props} /> : <NarrowOwnRow {...props} />;
}

function WideOwnRole({ item }: { item: OwnVacancy }) {
  return (
    <div className="vw-rt">
      <h3>
        <Link to={buildNodePath('v04', { vacancyId: item.id })} title={item.title}>
          {item.title}
        </Link>
      </h3>
      {item.company ? <div className="vw-co">{item.company}</div> : null}
      <div className="vw-meta">
        <span className="vw-pill is-off">Вы добавили</span>
      </div>
    </div>
  );
}

function WideOwnActions({ item, open, onToggle, onRemove, menuOpen, onMenu }: Omit<OwnRowProps, 'money'>) {
  return (
    <div className={`va vw-acts${menuOpen ? ' has-m' : ''}`} role="group" aria-label={`Действия: ${item.title}`}>
      <button
        className="vw-ib va-more"
        type="button"
        aria-label="Ещё действия"
        title="Ещё действия"
        aria-expanded={menuOpen}
        aria-controls={menuOpen ? `va-m-${item.id}` : undefined}
        onClick={() => onMenu(!menuOpen)}
      >
        <Icon name="more" />
      </button>
      <button
        className={`vw-ib vw-toggle${open ? ' is-open' : ''}`}
        type="button"
        aria-expanded={open}
        aria-controls={open ? `vacancy-details-${item.id}` : undefined}
        aria-label={`${open ? 'Свернуть' : 'Раскрыть'}: ${item.title}`}
        onClick={onToggle}
      >
        <Icon name="down" />
      </button>
      {menuOpen ? <OwnMenu id={item.id} title={item.title} url={safeHttpUrl(item.url)} onRemove={onRemove} onClose={() => onMenu(false)} /> : null}
    </div>
  );
}

/** Своя вакансия на широком экране (g14): метка «Вы добавили», действия в «…». */
function WideOwnRow({ item, money, open, onToggle, onRemove, menuOpen, onMenu }: OwnRowProps) {
  const place = item.location ?? (item.workFormat === 'remote' ? 'Удалённо' : 'Не указана');
  const format = item.workFormat ? (workFormatLabel(item.workFormat) ?? '').toLowerCase() : '';
  const today = isoRowDate(item.createdAt) === isoRowDate(new Date().toISOString());
  return (
    <tr className={`vt-row${open ? ' is-open' : ''}${item.comparing ? ' is-counting' : ''}`}>
      <td className="vt-c vt-role">
        <WideOwnRole item={item} />
      </td>
      <td className="vt-c vt-company">{item.company ?? '—'}</td>
      <td className="vt-c vt-money">
        <OwnMoney item={item} money={money} />
      </td>
      <td className="vt-c vt-fitc">
        <OwnFit item={item} />
      </td>
      <td className="vt-c vt-geo" title={place}>
        {place}
        {format && format !== place.toLowerCase() ? <small>{format}</small> : null}
      </td>
      <td className="vt-c vt-format">{format}</td>
      <td className="vt-c vt-date num">{today ? 'сегодня' : isoRowDate(item.createdAt)}</td>
      <td className="vt-c vt-acts">
        <WideOwnActions item={item} open={open} onToggle={onToggle} onRemove={onRemove} menuOpen={menuOpen} onMenu={onMenu} />
      </td>
    </tr>
  );
}

/** Процент своей вакансии — доля требований, найденных в профиле; меньше трёх требований — словами. */
function OwnFit({ item }: { item: OwnVacancy }) {
  const { coverage } = item;
  if (!coverage || coverage.total < OWN_FIT_MIN) {
    return (
      <span className="vw-fit is-none">
        <b>{item.comparing ? 'считаем…' : 'мало требований'}</b>
        <small>{item.comparing ? 'появится через минуту' : coverage ? `всего ${coverage.total} треб.` : ''}</small>
      </span>
    );
  }
  const percent = Math.round((coverage.matched / coverage.total) * 100);
  return (
    <span className="vw-fit">
      <b className={`fit vt-tone is-${vacancyFitTier(percent)} num`}>
        {percent}
        <span className="vw-pc"> %</span>
        <span className="vw-lv" aria-hidden="true">
          {[1, 2, 3, 4].map((tick) => (
            <i key={tick} className={tick <= fitTicks(percent) ? 'on' : ''} />
          ))}
        </span>
      </b>
      <small>по {coverage.total} треб.</small>
    </span>
  );
}

const OWN_FIT_MIN = 3;

function NarrowOwnActions({ item, onRemove, menuOpen, onMenu }: Pick<OwnRowProps, 'item' | 'onRemove' | 'menuOpen' | 'onMenu'>) {
  const mobile = useIsMobile();
  return (
    <div className={`va${menuOpen ? ' has-m' : ''}`} role="group" aria-label={`Действия: ${item.title}`}>
      <button className="va-b va-no" type="button" title="Удалить" aria-label={`Удалить: ${item.title}`} onClick={onRemove}>
        <Icon name="trash" />
      </button>
      {mobile ? (
        <button
          className="va-b va-more"
          type="button"
          title="Ещё действия"
          aria-label="Ещё действия"
          aria-expanded={menuOpen}
          aria-controls={menuOpen ? `va-m-${item.id}` : undefined}
          onClick={() => onMenu(!menuOpen)}
        >
          <Icon name="more" />
        </button>
      ) : null}
      {menuOpen ? <OwnMenu id={item.id} title={item.title} onRemove={onRemove} onClose={() => onMenu(false)} /> : null}
    </div>
  );
}

function NarrowOwnRow({ item, money, open, onToggle, onRemove, menuOpen, onMenu }: OwnRowProps) {
  const place = item.location ?? (item.workFormat === 'remote' ? 'Удалённо' : 'Не указана');
  return (
    <tr className={`vt-row${open ? ' is-open' : ''}${item.comparing ? ' is-counting' : ''}`}>
      <td className="vt-c vt-role">
        <div className="vt-rl">
          <button className="vt-toggle" type="button" aria-expanded={open} aria-controls={open ? `vacancy-details-${item.id}` : undefined} title={item.title} onClick={onToggle}>
            <span>{item.title}</span>
            <Icon name="down" className="vt-chev" />
          </button>
          <span className="tag va-tag va-mine" title="Видна только вам">
            ваша<span className="vh">, видна только вам</span>
          </span>
        </div>
      </td>
      <td className="vt-c vt-company" title={item.company ?? undefined}>
        {item.company ?? '—'}
      </td>
      <td className="vt-c vt-money">
        <OwnMoney item={item} money={money} />
      </td>
      <td className="vt-c vt-fitc">
        <CoverageCell item={item} />
      </td>
      <td className="vt-c vt-geo" title={place}>
        {place}
      </td>
      <td className="vt-c vt-format">{item.workFormat ? (workFormatLabel(item.workFormat) ?? '') : ''}</td>
      <td className="vt-c vt-date num">{isoRowDate(item.createdAt)}</td>
      <td className="vt-c vt-acts">
        <NarrowOwnActions item={item} onRemove={onRemove} menuOpen={menuOpen} onMenu={onMenu} />
      </td>
    </tr>
  );
}

export interface OwnRowsProps {
  readonly items: readonly OwnVacancy[];
  /** Валюта и курс списка: деньги своей вакансии показываются как у строк подборки. */
  readonly money: MoneyOptions;
  readonly onRemove: (id: string) => void;
}

/** Свои вакансии кандидата первыми строками таблицы с меткой «ваша» (макет v06c). */
export function OwnRows({ items, money, onRemove }: OwnRowsProps) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [menuId, setMenuId] = useState<string | null>(null);
  if (items.length === 0) return null;
  return (
    <tbody className="vt-own">
      {items.flatMap((item) => {
        const open = openId === item.id;
        const row = (
          <OwnRow
            key={item.id}
            item={item}
            money={money}
            open={open}
            onToggle={() => setOpenId(open ? null : item.id)}
            onRemove={() => onRemove(item.id)}
            menuOpen={menuId === item.id}
            onMenu={(next) => setMenuId(next ? item.id : null)}
          />
        );
        return open ? [row, <OwnDetail key={`${item.id}-detail`} item={item} />] : [row];
      })}
    </tbody>
  );
}
