import type { B640CompanyPerson } from '../../../../../shared/b640Companies';
import { Icon, InfoTip, Link, StatusLine } from '../../kit';
import { MessageDraft } from '../../messages/MessageDraft';
import { statusTag } from '../../platforms/contacts/contactsFilters';
import { buildNodePath } from '../../routes';
import {
  ACTION_LABELS,
  CIRCLES_TIP,
  NextStep,
  personRowId,
  type PeopleDraft,
  type PeopleNext,
} from '../card/CompanyPeople';
import type { CompanyPeopleState } from '../card/usePeople';
import { formatCount } from '../format';
import { RetryLine } from '../RetryLine';
import { writtenLabel, writeToLabel } from '../writeTo';
import { initials } from './initials';

/** Рекрутера зовут по имени, остальных — по шагу: «Написать знакомому», «Попросить представить». */
function actionLabel(person: B640CompanyPerson): string {
  if (person.nextStep === 'cold_application' && person.message && person.name) {
    const label = writeToLabel(person.name);
    return label === ACTION_LABELS.write_known_contact ? 'Написать рекрутеру' : label;
  }
  return ACTION_LABELS[person.nextStep];
}

function Action({ person, draft }: { readonly person: B640CompanyPerson; readonly draft: PeopleDraft }) {
  const sentAt = draft.sent.get(person.id);
  if (sentAt) {
    const tag = statusTag({ state: 'written', at: sentAt });
    return <span className={`co-sent ${tag.cls}`}>{tag.text}</span>;
  }
  if (person.message && person.name) {
    // Открытый черновик сам несёт кнопки: в строке повторять нечего (g19).
    if (draft.openId === person.id) return null;
    return (
      <button className="btn is-quiet" type="button" aria-expanded={false} onClick={() => draft.onToggle(person.id)}>
        {actionLabel(person)}
      </button>
    );
  }
  if (!person.vacancyId) return null;
  return (
    <Link className="btn is-quiet" to={buildNodePath('o02', { responseId: person.vacancyId })}>
      {actionLabel(person)}
    </Link>
  );
}

function Person({ person, draft }: { readonly person: B640CompanyPerson; readonly draft: PeopleDraft }) {
  const name = person.platformMember ? 'Участник openqareer' : (person.name ?? 'Без имени');
  const sub = person.platformMember
    ? ['Имя скрыто', person.roleTitle, person.evidence].filter(Boolean).join(' · ')
    : [person.roleTitle, person.evidence].filter(Boolean).join(', ');
  const open = draft.openId === person.id && !draft.sent.has(person.id);
  return (
    <li className="cow-person" id={personRowId(person.id)}>
      <span className="cow-ava" aria-hidden="true">
        {person.platformMember || !person.name ? <Icon name="user" /> : initials(person.name)}
      </span>
      <div className="cow-who-t">
        <b>
          {name}
          <span className={person.circle === 1 ? 'cow-circle is-1' : 'cow-circle'}>{`${person.circle} круг`}</span>
        </b>
        {sub ? <span>{sub}</span> : null}
      </div>
      <Action person={person} draft={draft} />
      {open && person.message && person.name ? (
        <div className="cow-draft">
          <MessageDraft
            target={person.message.target}
            kind={person.message.kind}
            recipientName={person.name}
            card={{ sentLabel: writtenLabel(person.name) }}
            onSent={(sentAt) => draft.onSent(person.id, sentAt)}
            onClose={() => draft.onToggle(person.id)}
          />
        </div>
      ) : null}
    </li>
  );
}

interface WidePeopleProps {
  readonly state: CompanyPeopleState;
  readonly next: PeopleNext;
  readonly draft: PeopleDraft;
}

function Body({ state, next, draft }: WidePeopleProps) {
  if (state.load === 'loading') return <StatusLine state="wait" text="Ищем знакомых в компании" />;
  if (state.load === 'error') return <RetryLine text="Люди не загрузились." onRetry={state.retry} />;
  if (state.people.length === 0) {
    return (
      <div className="cow-none">
        <b role="status">Знакомых в компании не нашли</b>
        <NextStep next={next} />
      </div>
    );
  }
  return (
    <ul>
      {state.people.map((person) => (
        <Person key={person.id} person={person} draft={draft} />
      ))}
    </ul>
  );
}

/** «Мои связи в компании» по макету g19. */
export function WidePeople(props: WidePeopleProps) {
  const total = props.state.load === 'ready' && props.state.total > 0 ? props.state.total : null;
  return (
    <section className="cow-ppl" aria-labelledby="co-ppl">
      <div className="cow-ppl-h">
        <h2 id="co-ppl">
          Мои связи в компании
          {total === null ? null : <> · <span className="num">{formatCount(total)}</span></>}
        </h2>
        <span>
          круги знакомства
          <InfoTip label="Что значат круги" text={CIRCLES_TIP} />
        </span>
      </div>
      <Body {...props} />
    </section>
  );
}
