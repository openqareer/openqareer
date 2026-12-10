import { useState, type ReactNode } from 'react';
import type { CampaignMetaView } from '../../coach/matchedVacancyApi';
import { SECTION_CACHE_KEYS } from '../../shell/sectionCache';
import { useShell } from '../shell/ShellContext';
import { pluralRu } from '../../../../shared/pluralRu';
import { Icon, Link } from '../kit';
import { buildNodePath, type B640Node } from '../routes';
import { BlockError, BlockSkeleton } from '../today/parts';
import { useLoad } from '../today/useLoad';
import { loadCampaign, loadRoles, type RolesData } from './careerApi';
import { pageAttrs } from './careerPaths';
import { ConditionsCard, SkillsCard } from './CareerCards';
import { roleLabel } from './roleLabel';
import { RolePickLoad } from './RolePickDialog';
import { RoleTable } from './RoleTable';
import { RolesEmpty } from './RolesEmpty';
import { useNarrowScreen } from './useNarrowScreen';
import { searchStrip, type RoleRow } from './rolesModel';
import { roleKey } from './useRolePick';
import { useCareerMark } from './loadMarks';

/** Ожидание и ошибка первого чтения ролей — на месте страницы. */
export function RolesLoad({
  node,
  state,
  children,
}: {
  readonly node: B640Node;
  readonly state?: string;
  readonly children: (data: RolesData, reload: () => void) => ReactNode;
}) {
  const load = useLoad(loadRoles, SECTION_CACHE_KEYS.careerRoles);
  if (load.state === 'ready') return <>{children(load.data, load.retry)}</>;
  return (
    <div className="page" {...pageAttrs(node, state)}>
      {load.state === 'loading' ? (
        <BlockSkeleton label="Подбираем роли" rows={3} />
      ) : (
        <BlockError text="Не удалось загрузить роли." onRetry={load.retry} />
      )}
    </div>
  );
}

/** B792: каркас карточки «Ваши роли» до ответа кампании — подпись на месте, роль скелетоном. */
export function RoleStripPlace() {
  useCareerMark('skeleton');
  return (
    <section className="card cr-card cr-next" role="status" aria-busy="true" aria-label="Ваши роли">
      <p className="cr-kicker">Ваши роли</p>
      <span className="ls-bar role-strip-sk" />
    </section>
  );
}

/** B839 (390): две плитки ролей, остальные раскрывает «Ещё N ролей». */
const TILES_NARROW = 2;

function SearchRoleList({
  titles,
  titlesRu,
  rows,
}: {
  readonly titles: readonly string[];
  readonly titlesRu: CampaignMetaView['titlesRu'];
  readonly rows: readonly RoleRow[] | null;
}) {
  const narrow = useNarrowScreen();
  const [all, setAll] = useState(false);
  if (titles.length === 0) return <p className="cr-sum">Роль поиска не выбрана</p>;
  const shown = narrow && !all ? titles.slice(0, TILES_NARROW) : titles;
  const rest = titles.length - shown.length;
  return (
    <>
      <ul className="cr-role-l">
        {shown.map((title) => (
          <li key={title}>
            <b>{roleLabel(title, titlesRu)}</b>
            <span className="cr-money num">
              {rows?.find((row) => roleKey(row.title) === roleKey(title))?.wage ?? ''}
            </span>
          </li>
        ))}
      </ul>
      {rest > 0 ? (
        <button className="cr-role-more" type="button" onClick={() => setAll(true)}>
          Ещё {pluralRu(rest, ['роль', 'роли', 'ролей'])}
          <Icon name="right" />
        </button>
      ) : null}
    </>
  );
}

function SearchRoleStrip({
  campaign,
  rows,
  onEdit,
}: {
  readonly campaign: CampaignMetaView;
  readonly rows: readonly RoleRow[] | null;
  readonly onEdit: () => void;
}) {
  const titles = campaign.roles.value;
  const strip = searchStrip(titles, campaign.titlesRu);
  useCareerMark('role');
  return (
    <section
      className={rows?.length === 0 ? 'card cr-card cr-next cr-desk' : 'card cr-card cr-next'}
      aria-labelledby="role-title"
    >
      <p className="cr-kicker">Ваши роли</p>
      <h2 className="vh" id="role-title">
        {strip?.title ?? 'Роль не выбрана'}
      </h2>
      <SearchRoleList titles={titles} titlesRu={campaign.titlesRu} rows={rows} />
      <div className="cr-form-act">
        {titles.length > 0 ? (
          <>
            <Link className="btn is-primary is-lg" to={buildNodePath('s07')}>
              Смотреть вакансии
            </Link>
            <button className="btn is-quiet" type="button" onClick={onEdit}>
              Сменить роли
            </button>
          </>
        ) : (
          <button className="btn is-primary is-lg" type="button" onClick={onEdit}>
            Выбрать роли
          </button>
        )}
      </div>
    </section>
  );
}

/**
 * S9 «Карьера» (v2, К3): одна страница — «Ваши роли», «Роли по вашему опыту»,
 * «Условия поиска» с «Релокацией» и «Проверка навыков». B792: роли поиска и таблица
 * читаются независимо; пока часть читается, на её месте каркас.
 */
export function RolesView({ node }: { readonly node: B640Node }) {
  const { search } = useShell();
  // «Выбрать роль» из проверки навыков открывает выбор роли поиска сразу (B645).
  const [picking, setPicking] = useState(() => new URLSearchParams(search).get('pick') === '1');
  const campaign = useLoad(loadCampaign, SECTION_CACHE_KEYS.careerCampaign);
  const roles = useLoad(loadRoles, SECTION_CACHE_KEYS.careerRoles);
  const data = roles.state === 'ready' ? roles.data : null;
  const noRows = data !== null && data.rows.length === 0;
  // Ни опыта, ни роли поиска (макет career#pusto): вместо страницы — объяснение и открытые разделы.
  const meta = data?.campaign ?? (campaign.state === 'ready' ? campaign.data : null);
  const bare = noRows && (meta?.roles.value.length ?? 0) === 0;
  useCareerMark('roles', data !== null);
  return (
    <div className="page cr-page" {...pageAttrs(node)}>
      {noRows ? <RolesEmpty desk={bare} onOwnRoleAdded={roles.retry} /> : null}
      {meta && !bare ? (
        <SearchRoleStrip
          campaign={meta}
          rows={data?.rows ?? null}
          onEdit={() => setPicking(true)}
        />
      ) : campaign.state === 'loading' ? (
        <RoleStripPlace />
      ) : null}
      {data && !bare ? (
        <div className={noRows ? 'cr-desk' : undefined}>
          <RoleTable rows={data.rows} onOwnRoleAdded={roles.retry} />
        </div>
      ) : null}
      {roles.state === 'loading' ? <BlockSkeleton label="Подбираем роли" rows={3} /> : null}
      {roles.state === 'error' ? (
        <BlockError text="Не удалось загрузить роли." onRetry={roles.retry} />
      ) : null}
      {bare ? null : (
        <div className={noRows ? 'cr-two cr-desk' : 'cr-two'}>
          <ConditionsCard />
          <SkillsCard role={meta?.roles.value[0]} waiting={data === null} />
        </div>
      )}
      {picking && data ? <RolePickLoad rows={data.rows} onClose={() => setPicking(false)} /> : null}
    </div>
  );
}
