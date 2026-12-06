import { Icon, Link } from '../kit';
import { buildNodePath } from '../routes';
import type { ProfessionData, ProfessionPath } from './professionPathApi';
import { bridgeRole, formatFork } from './professionPathModel';
import { skillCheckPath } from './skillCheckModel';

type Ready = Extract<ProfessionPath, { state: 'ready' }>;

const choosePath = `${buildNodePath('s02')}?status=changing_profession`;

type Missing = Ready['requirements'][number];

function MissingCells(props: {
  readonly missing: readonly Missing[];
  readonly target: string;
  readonly sample: number;
}) {
  if (props.missing.length === 0) return null;
  return (
    <section className="card cr-card cr-m-group" aria-labelledby="pm-miss">
      <div className="cr-sec-h">
        <h2 id="pm-miss">Чего не хватает</h2>
      </div>
      <ul className="cr-m-cells">
        {props.missing.map((item) => (
          <li key={item.name}>
            <Link to={skillCheckPath(props.target)}>
              <span className="cr-m-t">
                <b>{item.name}</b>
                <small>
                  Есть в {item.vacancies} из {props.sample} вакансий
                </small>
              </span>
              <Icon name="right" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Hero(props: { readonly path: Ready; readonly bridge: ReturnType<typeof bridgeRole> }) {
  const { path, bridge } = props;
  const owned = path.requirements.filter((item) => item.inProfile).length;
  const wage = path.wage?.state === 'ready' ? formatFork(path.wage.min, path.wage.max) : null;
  return (
    <section className="card cr-card cr-m-hero" aria-labelledby="pm-title">
      <p className="cr-kicker">Новая роль</p>
      <h2 className="cr-h-xl" id="pm-title">
        {path.target}
      </h2>
      {wage ? <p className="cr-m-wage num">{wage}</p> : null}
      <p className="cr-s">{path.sampleSize} вакансий профессии за 30 дней</p>
      <p className="cr-sum">
        {owned} из {path.requirements.length} требований уже есть в вашем опыте.
      </p>
      {bridge ? (
        <div className="cr-m-bridge">
          <b>Сначала: {bridge.label}</b>
          <span className="num">
            {bridge.wage ? `${bridge.wage} · ` : ''}
            {bridge.vacancies ?? 0} вакансий
          </span>
        </div>
      ) : null}
      <Link className="btn is-quiet cr-m-link" to={choosePath}>
        Сменить роль
      </Link>
    </section>
  );
}

/** s11 на 390 (макет career#smena): новая роль hero-карточкой, недостающее ячейками. */
export function ProfessionMobile({
  path,
  data,
}: {
  readonly path: Ready;
  readonly data: ProfessionData;
}) {
  const bridge = data.roles ? bridgeRole(data.roles.rows, path.target, path.requirements) : null;
  const missing = path.requirements.filter((item) => !item.inProfile);
  return (
    <div className="cr-mob cr-m-view">
      <Hero path={path} bridge={bridge} />
      <MissingCells missing={missing} target={path.target} sample={path.sampleSize} />
      <Link className="btn is-primary is-lg cr-pin" to={buildNodePath('s07')}>
        {bridge ? 'Вакансии промежуточной роли' : 'Смотреть вакансии'}
      </Link>
    </div>
  );
}
