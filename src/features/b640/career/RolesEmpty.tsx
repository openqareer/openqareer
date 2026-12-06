import { Icon, Link } from '../kit';
import { buildNodePath } from '../routes';
import { conditionsPath } from './careerPaths';
import { OwnRole } from './OwnRole';

/** s09 на 390 без ролей (макет career#pusto): объяснение, открытые разделы и «Добавить опыт» над таб-баром. */
export function RolesEmpty({ onOwnRoleAdded }: { readonly onOwnRoleAdded: () => void }) {
  return (
    <div className="cr-mob cr-m-view">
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
