import { useState } from 'react';
import { Button, Link, StatusLine } from '../../kit';
import { createDraft, DraftApiError, listDraftTopics } from '../../../today/linkedinDraftApi';
import { useNarrowScreen } from '../../career/useNarrowScreen';
import { buildNodePath } from '../../routes';
import { PlatformRetry } from '../PlatformRetry';
import { useLoad } from '../../today/useLoad';
import { LiError } from './LiError';
import { draftErrorText } from './useLinkedinDrafts';
import { getStrategy } from './strategyApi';
import { postTopicGroups } from './strategyModel';

const PROFILE_TOPICS = 6;
const QUOTA_TOPICS = 3;

interface Topics {
  readonly strategy: readonly string[];
  readonly profile: readonly { readonly id: string; readonly title: string }[];
}

async function readTopics(signal: AbortSignal): Promise<Topics> {
  const [strategy, page] = await Promise.all([
    getStrategy(signal).catch(() => null),
    listDraftTopics(PROFILE_TOPICS, 0),
  ]);
  const groups = postTopicGroups(strategy?.topics ?? [], page.items);
  return { strategy: groups.strategy, profile: groups.profile };
}

type Choice =
  | { readonly from: 'profile'; readonly id: string; readonly title: string }
  | { readonly from: 'strategy'; readonly title: string };

function TopicGroup({
  legend,
  items,
  choice,
  onPick,
}: {
  readonly legend: string;
  readonly items: readonly Choice[];
  readonly choice: Choice | null;
  readonly onPick: (choice: Choice) => void;
}) {
  if (!items.length) return null;
  return (
    <fieldset className="field">
      <legend>{legend}</legend>
      <div className="chips">
        {items.map((item) => (
          <label className="chip rw-rc" key={item.title}>
            <input
              type="radio"
              name="np-topic"
              checked={choice?.title === item.title && choice.from === item.from}
              onChange={() => onPick(item)}
            />
            <span>{item.title}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function draftInput(topic: string, choice: Choice | null) {
  return {
    kind: 'post' as const,
    topic,
    inputType: 'topic' as const,
    ...(choice?.from === 'profile' ? { topicId: choice.id } : {}),
  };
}

function OwnTopic({
  value,
  onChange,
}: {
  readonly value: string;
  readonly onChange: (value: string) => void;
}) {
  return (
    <div className="field">
      <label htmlFor="wr-o">Или своя тема</label>
      <input
        className="input"
        id="wr-o"
        type="text"
        maxLength={200}
        placeholder="Например, итоги года на складе"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}

/** g31f: черновики кончились по тарифу — темы остаются, текст открывает Max. */
function QuotaTopics({
  topics,
  message,
}: {
  readonly topics: readonly Choice[];
  readonly message: string;
}) {
  return (
    <section className="li2-card b6-nc" aria-labelledby="qt-t">
      <h2 id="qt-t" className="q-title">
        Темы для постов
      </h2>
      <ul className="b6-topics">
        {topics.slice(0, QUOTA_TOPICS).map(({ from, title }) => (
          <li key={`${from}:${title}`}>{title}</li>
        ))}
      </ul>
      <p className="b6-now">{message}</p>
      <div>
        <Link className="btn is-primary" to={buildNodePath('t03')}>
          Перейти на Max
        </Link>
      </div>
    </section>
  );
}

function topicChoices(topics: Topics) {
  return {
    profileItems: topics.profile.map((item) => ({ from: 'profile' as const, ...item })),
    strategyItems: topics.strategy.map((title) => ({ from: 'strategy' as const, title })),
  };
}

type Done = (draftId?: string) => void;

function Form({ topics, onDone }: { readonly topics: Topics; readonly onDone: Done }) {
  const [choice, setChoice] = useState<Choice | null>(null);
  const [own, setOwn] = useState('');
  const [state, setState] = useState<'idle' | 'busy' | 'error'>('idle');
  const [error, setError] = useState('');
  const [spent, setSpent] = useState('');
  const narrow = useNarrowScreen();
  const topic = own.trim() || choice?.title || '';
  async function start() {
    setState('busy');
    try {
      const draft = await createDraft(draftInput(topic, own.trim() ? null : choice));
      onDone(draft.id);
    } catch (reason) {
      if (reason instanceof DraftApiError && reason.code === 'quota_exhausted')
        setSpent(reason.message);
      setError(draftErrorText(reason));
      setState('error');
    }
  }
  if (state === 'busy') return <StatusLine state="wait" text="Готовим черновик…" />;
  const shown = own.trim() ? null : choice;
  const pick = (next: Choice) => {
    setOwn('');
    setChoice(next);
  };
  const { profileItems, strategyItems } = topicChoices(topics);
  if (spent && !narrow)
    return <QuotaTopics topics={[...strategyItems, ...profileItems]} message={spent} />;
  return (
    <section className="card rw-wr" aria-labelledby="wr-t">
      <h2 id="wr-t" className="q-title">
        О чём пост
      </h2>
      {state === 'error' ? <LiError text={error} onRetry={() => void start()} /> : null}
      <TopicGroup legend="Из вашего профиля" items={profileItems} choice={shown} onPick={pick} />
      <TopicGroup legend="Из ваших тем" items={strategyItems} choice={shown} onPick={pick} />
      <OwnTopic value={own} onChange={setOwn} />
      <div className="b6-acts">
        <Button variant="primary" disabled={!topic} onClick={() => void start()}>
          Подготовить черновик
        </Button>
        <Button variant="quiet" onClick={() => onDone()}>
          Отмена
        </Button>
      </div>
    </section>
  );
}

/** g31m «Новый пост»: тема из профиля, из стратегии или своя, затем черновик от ИИ. */
export function NewPostView({ onDone }: { readonly onDone: Done }) {
  const load = useLoad(readTopics);
  if (load.state === 'loading') return <StatusLine state="wait" text="Загружаем темы…" />;
  if (load.state === 'error')
    return <PlatformRetry text="Не удалось загрузить темы" onRetry={load.retry} />;
  return <Form topics={load.data} onDone={onDone} />;
}
