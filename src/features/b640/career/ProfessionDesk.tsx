import { Link } from '../kit';
import { buildNodePath } from '../routes';
import { useShell } from '../shell/ShellContext';
import type { ProfessionData, ProfessionPath } from './professionPathApi';
import { bridgeRole, formatFork, missingLine, vacanciesCount } from './professionPathModel';
import { skillCheckPath } from './skillCheckModel';

type Ready = Extract<ProfessionPath, { state: 'ready' }>;
type Bridge = ReturnType<typeof bridgeRole>;

const choosePath = `${buildNodePath('s02')}?status=changing_profession`;

function Hero({ path, bridge }: { readonly path: Ready; readonly bridge: Bridge }) {
  const owned = path.requirements.filter((item) => item.inProfile).length;
  const missing = path.requirements.length - owned;
  const wage = path.wage.state === 'ready' ? formatFork(path.wage.min, path.wage.max) : null;
  return (
    <section className="card cr-card cr-next cr-desk" aria-labelledby="path-title">
      <p className="cr-kicker">Новая роль</p>
      <h2 className="cr-h-xl" id="path-title">
        {path.target}
      </h2>
      <div className="cr-d-money">
        {wage ? <div className="cr-money num">{wage}</div> : null}
        <span className="cr-s num">{vacanciesCount(path.sampleSize)} профессии за 30 дней</span>
      </div>
      <p className="cr-sum">
        {owned} из {path.requirements.length} требований уже есть в вашем опыте.{' '}
        {missingLine(missing)}
      </p>
      {bridge ? (
        <div className="cr-row-line cr-d-step">
          <div className="cr-grow">
            <b>Сначала: {bridge.label}</b>
            <span className="cr-s num">
              {bridge.wage ? `${bridge.wage} · ` : ''}
              {vacanciesCount(bridge.vacancies ?? 0)}
            </span>
          </div>
        </div>
      ) : null}
      <div className="cr-form-act">
        <Link className="btn is-primary is-lg" to={buildNodePath('s07')}>
          {bridge ? 'Вакансии промежуточной роли' : 'Смотреть вакансии'}
        </Link>
        <Link className="btn is-quiet" to={choosePath}>
          Сменить роль
        </Link>
      </div>
    </section>
  );
}

function Missing({ path, checkReady }: { readonly path: Ready; readonly checkReady: boolean }) {
  const { openConsultant } = useShell();
  const missing = path.requirements.filter((item) => !item.inProfile);
  return (
    <section className="card cr-card cr-desk" aria-labelledby="miss-title">
      <div className="cr-sec-h">
        <h2 id="miss-title">Чего не хватает</h2>
      </div>
      <div className="cr-lines">
        {missing.map((item) => (
          <div className="cr-row-line" key={item.name}>
            <div className="cr-grow">
              <b>{item.name}</b>
              <span className="cr-s">
                Есть в {item.vacancies} из {path.sampleSize} вакансий
              </span>
            </div>
            {checkReady ? (
              <Link className="btn is-quiet" to={skillCheckPath(path.target)}>
                Проверить навык
              </Link>
            ) : null}
          </div>
        ))}
        <div className="cr-row-line">
          <div className="cr-grow">
            <b>Пример из вашего опыта</b>
            <span className="cr-s">Одна история для письма и интервью</span>
          </div>
          <button className="btn is-quiet" type="button" onClick={() => openConsultant()}>
            Рассказать
          </button>
        </div>
      </div>
    </section>
  );
}

/** Широкий экран s11 (макет career#smena): новая роль, чего не хватает; доход и отклики — ниже. */
export function ProfessionDesk({
  path,
  data,
}: {
  readonly path: Ready;
  readonly data: ProfessionData;
}) {
  const bridge = data.roles ? bridgeRole(data.roles.rows, path.target, path.requirements) : null;
  return (
    <>
      <Hero path={path} bridge={bridge} />
      <Missing path={path} checkReady={data.checkReady} />
    </>
  );
}
