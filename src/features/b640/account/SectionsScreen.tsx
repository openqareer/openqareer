import { useState } from 'react';
import {
  getNotificationChannelStatus,
  getNotificationPreferences,
} from '../../account/notificationPreferencesApi';
import { getAccount, getConnections } from '../../coach/coachApi';
import { useCandidateMediaSrc } from '../../resume/candidateMediaSrc';
import { getResumeStudio } from '../../resume/resumeApi';
import { getCandidateBillingSummary } from '../../shell/candidateBillingApi';
import { Icon } from '../kit/Icon';
import { buildNodePath, type B640Node } from '../routes';
import { Link } from '../shell/Link';
import { useShell } from '../shell/ShellContext';
import { connectionsSummary, notificationsSummary, securitySummary } from './model';
import { ConnectionsScreen } from './ConnectionsScreen';
import { initials } from './AccountSide';
import { ErrorLine, useLoad } from './parts';
import { useDesktopWidth } from './useDesktopWidth';

const PLAN_NAME = { free: 'Free', basic: 'Standard', pro: 'Pro', max: 'Max' } as const;

/** Подписи под разделами: что прочиталось, то и показано; сбой одного чтения остальных не трогает. */
interface Summaries {
  readonly security: string | null;
  readonly connections: string | null;
  readonly notifications: string | null;
  readonly plan: string | null;
  /** Фото из профиля; `null` — фото нет или профиль не прочитался. */
  readonly photoMediaId: string | null;
}

const valueOf = <T,>(result: PromiseSettledResult<T>): T | null =>
  result.status === 'fulfilled' ? result.value : null;

async function loadSummaries(): Promise<Summaries> {
  const [account, connections, preferences, channels, billing, profile] = await Promise.allSettled([
    getAccount(),
    getConnections(),
    getNotificationPreferences(),
    getNotificationChannelStatus(),
    getCandidateBillingSummary(),
    getResumeStudio(),
  ]);
  const sessions = valueOf(account)?.sessions;
  const links = valueOf(connections);
  const events = valueOf(preferences);
  const plan = valueOf(billing)?.currentPlan;
  return {
    security: sessions ? securitySummary(sessions.length) : null,
    connections: links ? connectionsSummary(links) : null,
    // Канал не прочитался — Telegram не называем: лучше недосказать, чем пообещать лишнее.
    notifications: events
      ? notificationsSummary(events, valueOf(channels)?.telegram.connected === true)
      : null,
    plan: plan ? PLAN_NAME[plan] : null,
    photoMediaId: valueOf(profile)?.draft?.candidate.photoMediaId ?? null,
  };
}

function SectionRow({ code, title, value }: { code: string; title: string; value: string | null }) {
  return (
    <li>
      <Link className="acx-row" to={buildNodePath(code)}>
        <span className="acx-l">
          <span className="acx-t">{title}</span>
          {value ? <span className="acx-s">{value}</span> : null}
        </span>
        <Icon name="right" />
      </Link>
    </li>
  );
}

/** Фото кандидата из профиля; фото нет — инициалы. */
function Photo({ mediaId, name }: { readonly mediaId: string | null; readonly name: string }) {
  const src = useCandidateMediaSrc(mediaId ?? undefined);
  if (src) return <img className="acx-av" src={src} alt="" width={56} height={56} />;
  return (
    <span className="acx-av" aria-hidden="true">
      {initials(name)}
    </span>
  );
}

/** «Выйти из аккаунта» отдельной группой под разделами (g33). */
function SignOutRow() {
  const { signOut } = useShell();
  const [failed, setFailed] = useState(false);
  return (
    <div className="acx-list">
      <button
        className="acx-row is-plain"
        type="button"
        onClick={() => void signOut().catch(() => setFailed(true))}
      >
        <Icon name="out" />
        <span className="acx-t">Выйти из аккаунта</span>
      </button>
      {failed ? <ErrorLine text="Выйти не получилось" /> : null}
    </div>
  );
}

/** n00 «Аккаунт»: разделы списком (на 390 — вход в аккаунт вместо вкладок). */
export function SectionsScreen({ node }: { readonly node: B640Node }) {
  // От 768 px «Аккаунт» открывается на «Подключениях» с боковой карточкой разделов (макет v2).
  if (useDesktopWidth()) return <ConnectionsScreen node={node} />;
  return <SectionsList node={node} />;
}

function SectionsList({ node }: { readonly node: B640Node }) {
  const { session } = useShell();
  const load = useLoad(loadSummaries);
  const summaries = load.state === 'ready' ? load.data : null;
  const name = session.displayName ?? session.username;
  return (
    <div
      className="page set-page"
      data-b640-node={node.code}
      data-b640-section={node.section}
      aria-busy={load.state === 'loading' || undefined}
    >
      <section className="acx-id" aria-labelledby="b640-account-name">
        <Photo mediaId={summaries?.photoMediaId ?? null} name={name} />
        <div>
          <h2 className="acx-name" id="b640-account-name">
            {name}
          </h2>
          {session.email ? <p className="acx-s">{session.email}</p> : null}
        </div>
      </section>
      <section aria-label="Разделы аккаунта">
        <ul className="acx-list">
          <SectionRow code="n03" title="Подключения" value={summaries?.connections ?? null} />
          <SectionRow code="n02" title="Уведомления" value={summaries?.notifications ?? null} />
          <SectionRow code="n04" title="Вход и безопасность" value={summaries?.security ?? null} />
          <SectionRow code="n05" title="Согласия и данные" value="Согласия, выгрузка, удаление" />
          <SectionRow code="t03" title="Подписка и оплата" value={summaries?.plan ?? null} />
          <SectionRow code="n06" title="Приложение" value="Тема, язык, часовой пояс, валюта" />
        </ul>
      </section>
      <SignOutRow />
    </div>
  );
}
