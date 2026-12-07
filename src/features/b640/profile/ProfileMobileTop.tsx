import { useEffect, useState } from 'react';
import type { CandidateStatusState } from '../../../../shared/candidateStatus';
import { pluralRu } from '../../../../shared/pluralRu';
import { useCandidateMediaSrc } from '../../resume/candidateMediaSrc';
import type { ResumeDraft } from '../../resume/resumeTypes';
import { initialsFor } from '../../shell/accountIdentity';
import { loadSelectionTotal } from '../career/careerApi';
import { Icon, Link } from '../kit';
import { buildNodePath } from '../routes';
import { PROFILE_TABS } from '../routes/profile';
import { CONSULTANT_PATH } from '../shell/navigation';
import { SecTabs } from '../shell/SecTabs';
import type { Load } from '../today/useLoad';
import { CityRow } from './CityRow';
import { Cell, MobileGroup } from './MobileCells';
import type { ProfileTerms } from './profileAsideApi';
import { headLine } from './profileModel';

interface IdentityProps {
  readonly draft: ResumeDraft;
  readonly status: Load<CandidateStatusState>;
}

/** Личность по центру: фото, имя, должность, город и статус поиска. */
export function Identity({ draft, status }: IdentityProps) {
  const name = draft.candidate.fullName?.trim();
  const role = headLine(draft) || draft.experience[0]?.title?.trim();
  const photo = useCandidateMediaSrc(draft.candidate.photoMediaId);
  return (
    <section className="pf-m-id" aria-labelledby="ph-name">
      <div className="pf-m-av-w">
        {photo ? (
          <img className="pf-m-av" src={photo} alt="Фото профиля" width={84} height={84} />
        ) : (
          <span className="pf-m-av" aria-hidden="true">
            {initialsFor(name)}
          </span>
        )}
        <Link className="pf-m-av-e" to={buildNodePath('p08')} aria-label="Изменить фото">
          <Icon name="camera" />
        </Link>
      </div>
      <h2 className="pf-m-name" id="ph-name">
        {name || 'Имя не указано'}
      </h2>
      {role ? <p className="pf-m-role">{role}</p> : null}
      <CityRow draft={draft} compact />
      {status.state === 'ready' ? (
        <Link
          className="pf-m-st"
          to={buildNodePath('s02')}
          aria-label={`Сменить статус: ${status.data.current.title}`}
        >
          <i aria-hidden="true" />
          {status.data.current.title}
          <Icon name="down" />
        </Link>
      ) : null}
    </section>
  );
}

/** Вкладки раздела стоят под личностью (макет G8); полосу оболочки на этом экране прячет CSS. */
export function ProfileTabsInline() {
  const tabs = PROFILE_TABS.tabs.map((tab) => ({
    label: tab.label,
    path: buildNodePath(tab.code),
    current: tab.code === 's01',
  }));
  return <SecTabs label={PROFILE_TABS.label} tabs={tabs} className="pf-m-tabs" />;
}

/** Число вакансий по ролям считается после показа экрана: расчёт подборки долгий. */
function useRolesTotal(titles: readonly string[]): number | null {
  const [total, setTotal] = useState<number | null>(null);
  const key = titles.join('\n');
  useEffect(() => {
    setTotal(null);
    if (!key) return undefined;
    const controller = new AbortController();
    loadSelectionTotal(key.split('\n'), controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setTotal(value);
      })
      .catch(() => setTotal(null));
    return () => controller.abort();
  }, [key]);
  return total;
}

function totalLine(total: number | null): string | null {
  if (!total) return null;
  return `${pluralRu(total, ['вакансия', 'вакансии', 'вакансий'])} за месяц по этим ролям`;
}

/** «Ищу работу как»: роли поиска ячейками, своя роль и переход к вакансиям. */
export function SearchRoles({ terms }: { readonly terms: Load<ProfileTerms> }) {
  const titles = terms.state === 'ready' ? terms.data.titles : [];
  const total = useRolesTotal(titles);
  if (terms.state !== 'ready') return null;
  return (
    <>
      <MobileGroup title="Ищу работу как" foot={totalLine(total)}>
        <ul className="pf-m-list">
          {terms.data.roles.map((role) => (
            <Cell key={role} to={buildNodePath('s09')} title={role} />
          ))}
          {terms.data.roles.length === 0 ? (
            <Cell to={buildNodePath('s09')} title="Условия поиска" />
          ) : null}
          <Cell to={buildNodePath('s10')} title="Своя роль" icon="plus" chevron={false} />
        </ul>
      </MobileGroup>
      {terms.data.roles.length > 0 ? (
        <Link className="btn is-primary pf-m-wide" to={buildNodePath('s07')}>
          Смотреть вакансии
        </Link>
      ) : null}
    </>
  );
}

const LATER_KEY = 'oq.profile.nudge.later';

/** Просьба рассказать о результатах: пока есть место работы без них. */
export function ResultsNudge() {
  const [later, setLater] = useState(() => window.sessionStorage.getItem(LATER_KEY) === '1');
  if (later) return null;
  return (
    <section className="pf-m-card is-tint" aria-labelledby="pf-m-next">
      <h2 id="pf-m-next">Расскажите, чего вы добились на работе</h2>
      <p>Ваши результаты появятся в резюме и письмах: работодатель сразу увидит, чем вы сильны.</p>
      <div className="pf-m-ca">
        <Link className="pf-m-btn" to={CONSULTANT_PATH}>
          <Icon name="chat" />
          Рассказать
        </Link>
        <button
          type="button"
          className="pf-m-link"
          onClick={() => {
            window.sessionStorage.setItem(LATER_KEY, '1');
            setLater(true);
          }}
        >
          Не сейчас
        </button>
      </div>
    </section>
  );
}
