import { useEffect, useRef } from 'react';
import type { LinkedinProfileView } from '../../../../../shared/b640LinkedinProfile';
import type { SectionProps } from '../../sections';
import { useLoad } from '../../today/useLoad';
import { isTauriEnvironment } from '../../../../services/desktop/desktopBridge';
import { AppWorks } from '../AppWorks';
import { getLinkedinProfile } from './linkedinProfileApi';
import './linkedin.css';
import { DeskError, DeskPage, DeskWait } from './desk/DeskPage';
import { NotConnectedDesk, ProfileDesk } from './desk/ProfileDesk';

type ProfileLoad = ReturnType<typeof useLoad<LinkedinProfileView>>;

/** Пересказ «О себе» и «Опыта» пишется в фоне: перечитываем экран, пока сервер не скажет, что готово. */
const REWRITE_POLL_MS = 4_000;
const REWRITE_POLLS_MAX = 15;

function useRewriteRefresh(load: ProfileLoad): void {
  const polls = useRef(0);
  const rewriting = load.state === 'ready' && load.data.kind === 'ready' && load.data.rewriting;
  const { retry } = load;
  // Каждый новый ответ сервера — повод решить заново, ждать ли ещё.
  const data = load.state === 'ready' ? load.data : null;
  useEffect(() => {
    if (!rewriting || polls.current >= REWRITE_POLLS_MAX) return undefined;
    const timer = setTimeout(() => {
      polls.current += 1;
      retry();
    }, REWRITE_POLL_MS);
    return () => clearTimeout(timer);
  }, [rewriting, retry, data]);
}

function DeskBody({ load }: { readonly load: ProfileLoad }) {
  if (load.state === 'loading') return <DeskWait text="Загружаем LinkedIn…" />;
  if (load.state === 'error')
    return <DeskError text="Не удалось загрузить LinkedIn" onRetry={load.retry} />;
  if (load.data.kind === 'no_import')
    return isTauriEnvironment() ? <NotConnectedDesk /> : <AppWorks platform="linkedin" />;
  const { rewriting, sections } = load.data;
  return (
    <>
      {rewriting ? <DeskWait text="Готовим тексты для «О себе» и опыта…" /> : null}
      <ProfileDesk key={rewriting ? 'rewriting' : 'ready'} initial={sections} />
    </>
  );
}

/** Узел a03 и его состояние a03n: семь разделов из импорта LinkedIn или «Подключить». */
export function ProfileScreen({ node }: SectionProps) {
  const load = useLoad(getLinkedinProfile);
  useRewriteRefresh(load);
  const connected = load.state === 'ready' && load.data.kind === 'ready';
  return (
    <DeskPage node={node} tab={connected ? 'profile' : null}>
      <DeskBody load={load} />
    </DeskPage>
  );
}
