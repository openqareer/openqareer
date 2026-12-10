import { Icon, Link } from '../kit';
import { buildNodePath } from '../routes';
import { conditionsPath } from './careerPaths';
import { OwnRole } from './OwnRole';

/** s09 без ролей на 1440 (макет career#pusto): объяснение с «Добавить опыт» и открытые разделы. */
function RolesEmptyDesk({ onOwnRoleAdded }: { readonly onOwnRoleAdded: () => void }) {
  return (
    <div className="cr-d-only cr-d-stack">
      <section className="card cr-card cr-next" aria-labelledby="empty-d-title">
        <h2 className="cr-h-xl" id="empty-d-title">
          Роли появятся после опыта
        </h2>
        <p className="cr-sum">
          По резюме покажем три роли с зарплатой. Если роль уже знаете, назовите её.
        </p>
        <div className="cr-form-act">
          <Link className="btn is-primary is-lg" to={buildNodePath('p04')}>
            Добавить опыт
          </Link>
          <OwnRole onAdded={onOwnRoleAdded} />
        </div>
      </section>
      <section className="card cr-card" aria-labelledby="open-d-title">
        <div className="cr-sec-h">
          <h2 id="open-d-title">Уже открыто</h2>
        </div>
        <div className="cr-lines">
          <div className="cr-row-line">
            <div className="cr-grow">
              <b>Условия поиска</b>
              <span className="cr-s">Город, деньги, формат</span>
            </div>
            <Link className="btn is-quiet" to={conditionsPath()}>
              Изменить
            </Link>
          </div>
          <div className="cr-row-line">
            <div className="cr-grow">
              <b>Релокация</b>
              <span className="cr-s">Работа в другом городе или стране</span>
            </div>
            <Link className="btn is-quiet" to={buildNodePath('c06')}>
              Открыть
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}

/** s09 на 390 без ролей (макет career#pusto): объяснение, открытые разделы и «Добавить опыт» над таб-баром. */
export function RolesEmpty({
  desk,
  onOwnRoleAdded,
}: {
  readonly desk: boolean;
  readonly onOwnRoleAdded: () => void;
}) {
  return (
    <>
      {desk ? <RolesEmptyDesk onOwnRoleAdded={onOwnRoleAdded} /> : null}
      <RolesEmptyMobile onOwnRoleAdded={onOwnRoleAdded} />
    </>
  );
}

function RolesEmptyMobile({ onOwnRoleAdded }: { readonly onOwnRoleAdded: () => void }) {
  return (
    <div className="cr-mob cr-m-view cr-m-only">
      <section className="card cr-card" aria-labelledby="empty-title">
        <div className="cr-sec-h">
          <h2 id="empty-title">Роли появятся после опыта</h2>
        </div>
        <p className="cr-sum">
          По резюме покажем три роли с зарплатой. Если роль уже знаете, назовите её.
        </p>
        <div className="cr-form-act">
          <OwnRole onAdded={onOwnRoleAdded} />
        </div>
      </section>
      <section className="card cr-card cr-m-group" aria-labelledby="open-title">
        <div className="cr-sec-h">
          <h2 id="open-title">Уже открыто</h2>
        </div>
        <ul className="cr-m-cells">
          <li>
            <Link to={conditionsPath()}>
              <span className="cr-m-t">
                <b>Условия поиска</b>
                <small>Город, деньги, формат</small>
              </span>
              <Icon name="right" />
            </Link>
          </li>
          <li>
            <Link to={buildNodePath('c06')}>
              <span className="cr-m-t">
                <b>Релокация</b>
                <small>Работа в другом городе или стране</small>
              </span>
              <Icon name="right" />
            </Link>
          </li>
        </ul>
      </section>
      <Link className="btn is-primary is-lg cr-pin" to={buildNodePath('p04')}>
        Добавить опыт
      </Link>
    </div>
  );
}
