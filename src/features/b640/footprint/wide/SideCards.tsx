import type { FootprintNetworkStatus } from '../../../../../shared/footprintRisk';
import { pluralRu } from '../../../../../shared/pluralRu';
import { Button, Icon, Link, useIsMobile, type IconName } from '../../kit';
import { buildNodePath } from '../../routes';
import { useAddLink } from '../AddLink';
import { LINK_MAX, LINKS_MAX } from '../addLinkModel';
import { auditProgress, findingsWord, type PlanItem } from '../footprintModel';
import { stateLine } from '../NetworkRows';
import { RemoveLink } from '../RemoveLink';
import type { FootprintData } from '../useFootprint';

/** «Проверка»: что увидит работодатель по категориям и сколько источников пройдено. */
export function CheckCard({ data }: { readonly data: FootprintData }) {
  const { done, total } = auditProgress(data.audit);
  return (
    <section className="fp-card" aria-labelledby="fp-w-check">
      <div className="fp-w-h">
        <h2 id="fp-w-check">Проверка</h2>
        <span className="num">{`${done} из ${total}`}</span>
      </div>
      <ul className="fp-w-cats">
        {data.summary.categories.map((category) => (
          <li key={category.id}>
            <Icon name="checkc" />
            <span>{category.title}</span>
            <span className="fp-w-r">
              {category.count > 0
                ? [findingsWord(category.count), category.levelLabel].filter(Boolean).join(' · ')
                : 'нет находок'}
            </span>
          </li>
        ))}
      </ul>
      <progress className="fp-w-bar" aria-label="Проверено источников" max={total} value={done} />
    </section>
  );
}

export function NetworksCard({
  networks,
}: {
  readonly networks: readonly FootprintNetworkStatus[] | undefined;
}) {
  if (!networks?.length) return null;
  return (
    <section className="fp-card" aria-labelledby="fp-w-nets">
      <div className="fp-w-h">
        <h2 id="fp-w-nets">Соцсети</h2>
      </div>
      <ul className="fp-w-rows">
        {networks.map((item) => (
          <li key={item.network}>
            <Icon name={item.network as IconName} />
            <span className="fp-w-grow">
              {item.label}
              <span className="s">{stateLine(item)}</span>
              {item.state === 'not_checked' && item.reason ? (
                <span className="s">{item.reason}</span>
              ) : null}
            </span>
            {item.url ? (
              <a
                className="btn is-quiet"
                href={item.url}
                rel="noopener noreferrer"
                target="_blank"
                aria-label={`Открыть ${item.label}, откроется в новой вкладке`}
              >
                Открыть
              </a>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

function NewLink() {
  const { value, busy, error, change, submit } = useAddLink();
  return (
    <form className="fp-w-add" noValidate onSubmit={(event) => void submit(event)}>
      <label className="vh" htmlFor="fp-w-link">
        Ссылка на страницу о вас
      </label>
      <input
        id="fp-w-link"
        type="url"
        placeholder="https://"
        autoCapitalize="none"
        maxLength={LINK_MAX}
        value={value}
        readOnly={busy}
        aria-invalid={error !== null || undefined}
        aria-describedby={error ? 'fp-w-link-e' : undefined}
        onChange={(event) => change(event.target.value)}
      />
      <Button type="submit" busy={busy}>
        Добавить ссылку
      </Button>
      {error ? (
        <small className="is-err" id="fp-w-link-e" role="alert">
          <Icon name="warn" />
          {error}
        </small>
      ) : null}
    </form>
  );
}

/** «Где ещё искать»: ссылки из контактов профиля, по ним строится поиск. */
export function LinksCard({ plan }: { readonly plan: readonly PlanItem[] }) {
  const links = [...new Set(plan.flatMap((item) => item.profileLink ?? []))];
  const mobile = useIsMobile();
  const word = pluralRu(LINKS_MAX, ['ссылки', 'ссылок', 'ссылок']).replace(/^\d+\s/u, '');
  return (
    <section className="fp-card" aria-labelledby="fp-w-links">
      <div className="fp-w-h">
        <h2 id="fp-w-links">Где ещё искать</h2>
        <span className="num">{`${links.length} из ${LINKS_MAX} ${word}`}</span>
      </div>
      <p className="fp-w-note">
        {mobile ? null : 'Увидите то же, что найдёт работодатель по вашему имени '}
        <Link className="fp-w-change" to={buildNodePath('f01')}>
          Изменить
        </Link>
      </p>
      {links.length > 0 ? (
        <ul className="fp-w-rows">
          {links.map((link) => (
            <li key={link}>
              <Icon name="link" />
              <span className="fp-w-grow">{link.replace(/^https?:\/\//u, '')}</span>
              <RemoveLink link={link} named />
            </li>
          ))}
        </ul>
      ) : null}
      <NewLink />
    </section>
  );
}
