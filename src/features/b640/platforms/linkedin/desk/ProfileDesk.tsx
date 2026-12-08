import type {
  LinkedinPlace,
  LinkedinSectionView,
} from '../../../../../../shared/b640LinkedinProfile';
import { LINKEDIN_VARIANTS_MAX } from '../../../../../../shared/b640LinkedinProfile';
import { pluralRu } from '../../../../../../shared/pluralRu';
import { useNarrowScreen } from '../../../career/useNarrowScreen';
import { Icon, Link } from '../../../kit';
import { buildNodePath } from '../../../routes';
import { CopyButton } from '../CopyButton';
import { useProfile, type OfferHandlers } from '../useLinkedinProfile';
import {
  DoneControl,
  OfferVariantSwitch,
  useOfferActions,
  useShownVariant,
  type SectionOfferProps,
} from '../SectionOffer';
import { changeTitle, pendingKeys, SECTION_TITLES, sectionOffers } from '../profileSectionModel';
import { DeskError } from './DeskPage';
import { ImportChoice } from './ImportChoice';

/** Листание вариантов, «Скопировать» и «Переписать с ИИ» рядом с «Выполнено». */
function OfferTools({
  offer,
  label,
  locked,
  shown,
  left,
  busy,
  onRewrite,
}: SectionOfferProps & {
  readonly shown: ReturnType<typeof useShownVariant>;
  readonly left: number;
  readonly busy: 'done' | 'variant' | null;
  readonly onRewrite: () => void;
}) {
  return (
    <>
      <OfferVariantSwitch
        label={label}
        index={shown.index}
        total={offer.variants.length}
        onSelect={shown.select}
      />
      <CopyButton text={shown.text} label={label} className="ib" />
      <button
        className="ib"
        type="button"
        aria-label={`Переписать с ИИ: ${label} · осталось ${left}`}
        aria-busy={busy === 'variant' || undefined}
        disabled={busy !== null || locked === true || left === 0}
        onClick={onRewrite}
      >
        <Icon name="refresh" />
      </button>
    </>
  );
}

/** Предложение раздела: текст, «Скопировать», «Переписать с ИИ», «Выполнено». */
function Offer(props: SectionOfferProps) {
  const { offer, label } = props;
  const { busy, failed, run } = useOfferActions(props);
  const shown = useShownVariant(offer);
  const left = Math.max(0, LINKEDIN_VARIANTS_MAX - offer.variants.length);
  const textId = `li-new-${offer.key.replace(/[^A-Za-z0-9_-]/gu, '-')}`;
  const done = (
    <DoneControl
      offer={offer}
      label={label}
      textId={textId}
      busy={busy === 'done'}
      onDone={() => void run('done')}
    />
  );
  return (
    <>
      <div className="b6-offer">
        <p id={textId} aria-live="polite">
          {shown.text}
        </p>
        <div className="b6-oa">
          {offer.doneAt ? null : (
            <OfferTools
              {...props}
              shown={shown}
              left={left}
              busy={busy}
              onRewrite={() => void run('variant')}
            />
          )}
          {done}
        </div>
      </div>
      {failed ? (
        <DeskError
          text={failed.text}
          onRetry={failed.final ? undefined : () => void run(failed.kind)}
        />
      ) : null}
    </>
  );
}

function Place({
  place,
  handlers,
}: {
  readonly place: LinkedinPlace;
  readonly handlers: OfferHandlers;
}) {
  return (
    <>
      <p className="b6-now">{[place.label, place.current].filter(Boolean).join('. ')}</p>
      {place.offer ? <Offer offer={place.offer} label={place.label} {...handlers} /> : null}
    </>
  );
}

/** На телефоне два места работы на виду, остальные раскрываются, как в «Профиле». */
const PLACES_VISIBLE = 2;

function Places({
  places,
  handlers,
}: {
  readonly places: readonly LinkedinPlace[];
  readonly handlers: OfferHandlers;
}) {
  const narrow = useNarrowScreen();
  const shown = narrow ? places.slice(0, PLACES_VISIBLE) : places;
  const rest = places.slice(shown.length);
  const names = rest.map((place) => place.label.split(' · ')[0]).join(', ');
  return (
    <>
      {shown.map((place) => (
        <Place key={place.id} place={place} handlers={handlers} />
      ))}
      {rest.length > 0 ? (
        <details className="li2-more">
          <summary>
            <Icon name="down" />
            <span>
              {`Ещё ${pluralRu(rest.length, ['место работы', 'места работы', 'мест работы'])} · ${names}`}
            </span>
          </summary>
          {rest.map((place) => (
            <Place key={place.id} place={place} handlers={handlers} />
          ))}
        </details>
      ) : null}
    </>
  );
}

function Section({
  section,
  handlers,
}: {
  readonly section: LinkedinSectionView;
  readonly handlers: OfferHandlers;
}) {
  const title = SECTION_TITLES[section.id];
  const empty = !section.current && !section.offer && !section.places?.length;
  return (
    <section className="b6-sec" aria-label={title}>
      <h3>{title}</h3>
      {section.places ? (
        <Places places={section.places} handlers={handlers} />
      ) : (
        <>
          {section.current ? <p className="b6-now">{section.current}</p> : null}
          {empty ? <p className="b6-now">В импорте LinkedIn этого раздела нет</p> : null}
          {section.offer ? <Offer offer={section.offer} label={title} {...handlers} /> : null}
        </>
      )}
    </section>
  );
}

/** Главная строка: что изменить, а когда всё выполнено — «Новый пост». */
function Lead({ sections }: { readonly sections: readonly LinkedinSectionView[] }) {
  const offered = sections.filter((section) => sectionOffers(section).length > 0).length;
  const applied = offered > 0 && pendingKeys(sections).length === 0;
  return (
    <h2 className="b6-lead">{applied ? 'Все предложения выполнены' : changeTitle(sections)}</h2>
  );
}

/** Одна главная кнопка экрана: отметить всё, а когда всё выполнено — новый пост. */
function Primary({
  pending,
  busy,
  onAll,
}: {
  readonly pending: boolean;
  readonly busy: boolean;
  readonly onAll: () => void;
}) {
  if (!pending)
    return (
      <Link className="btn is-primary" to={`${buildNodePath('a03b')}?view=new`}>
        Новый пост
      </Link>
    );
  return (
    <button
      className="btn is-primary"
      type="button"
      aria-busy={busy || undefined}
      disabled={busy}
      onClick={onAll}
    >
      <Icon name="check" />
      Отметить все выполненными
    </button>
  );
}

/** linkedin.html «Профиль» и «Применено»: одна колонка разделов. */
export function ProfileDesk({ initial }: { readonly initial: readonly LinkedinSectionView[] }) {
  const { sections, handlers, allBusy, allFailed, doneAll } = useProfile(initial);
  const pending = pendingKeys(sections).length > 0;
  const offered = sections.some((section) => sectionOffers(section).length > 0);
  return (
    <div className="b6-prof">
      <div className="b6-main">
        <Lead sections={sections} />
        {pending || offered ? (
          <div className="li2-pin">
            <Primary pending={pending} busy={allBusy} onAll={() => void doneAll()} />
          </div>
        ) : null}
        {allFailed ? (
          <DeskError text="Не удалось сохранить отметки" onRetry={() => void doneAll()} />
        ) : null}
        {sections.map((section) => (
          <Section key={section.id} section={section} handlers={handlers} />
        ))}
      </div>
    </div>
  );
}

/** linkedin.html «Не подключён»: подключение живёт в «Аккаунте». */
export function NotConnectedDesk() {
  return (
    <section className="li2-card b6-nc" aria-labelledby="li-off-t">
      <h2 className="q-title" id="li-off-t">
        LinkedIn не подключён
      </h2>
      <p className="b6-now">Подключите профиль, и мы предложим, что изменить в каждом разделе.</p>
      <ImportChoice />
      <div className="li2-pin">
        <Link className="btn is-primary" to={buildNodePath('n03')} aria-label="Подключить LinkedIn">
          Подключить
        </Link>
      </div>
    </section>
  );
}
