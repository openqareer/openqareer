import { useEffect } from 'react';
import { getResumeStudio } from '../../resume/resumeApi';
import type { ResumeStudioView } from '../../resume/resumeTypes';
import { Button, Icon, useIsMobile } from '../kit';
import type { B640Node } from '../routes';
import { useLoad } from '../today/useLoad';
import { PROFILE_CHANGED } from './profileChanged';
import './profile.css';
import { getIncome } from './profileExtrasApi';
import { getStatus } from './statusChoice';
import { ProfileDesktop } from './ProfileDesktop';
import { ProfileMobile } from './ProfileMobile';
import { loadTerms } from './profileAsideApi';

export function loadProfile(): Promise<ResumeStudioView> {
  return getResumeStudio();
}

function LoadState({
  state,
  onRetry,
}: {
  readonly state: 'loading' | 'error' | 'ready';
  readonly onRetry: () => void;
}) {
  if (state === 'loading') {
    return (
      <p className="ls-state col-wide" role="status">
        <span>Загружаем профиль…</span>
      </p>
    );
  }
  if (state === 'error') {
    return (
      <div className="c12-alert col-wide" role="alert">
        <Icon name="warn" />
        <div>
          <p className="c12-alert-t">Профиль не загрузился</p>
        </div>
        <Button size="sm" icon="repeat" onClick={onRetry}>
          Повторить
        </Button>
      </div>
    );
  }
  return null;
}

/** g08z: на широком окне ожидание и сбой — карточкой на месте раздела. */
function DesktopLoadState({
  state,
  onRetry,
}: {
  readonly state: 'loading' | 'error' | 'ready';
  readonly onRetry: () => void;
}) {
  if (state === 'loading') {
    return (
      <section className="card ls-skel" aria-busy="true">
        <span className="vh" role="status">
          Загружаем профиль
        </span>
        <div className="mx-skel" aria-hidden="true">
          <i />
          <i />
          <i />
        </div>
      </section>
    );
  }
  if (state !== 'error') return null;
  return (
    <section className="card">
      <p className="err mx-failed" role="alert">
        <Icon name="warn" />
        Не удалось загрузить профиль.
        <button className="btn is-line" type="button" onClick={onRetry}>
          Повторить
        </button>
      </p>
    </section>
  );
}

/** s01 «Профиль › Мой опыт»: на 1440 и на 390 свой вывод одних и тех же данных. */
export function ProfileScreen({
  node,
  editId,
  educationId,
}: {
  readonly node: B640Node;
  /** p07 на широком окне: место работы правится внутри «Опыта». */
  readonly editId?: string;
  /** p07c на широком окне: запись об учёбе правится на месте. */
  readonly educationId?: string;
}) {
  const profile = useLoad(loadProfile);
  const status = useLoad(getStatus);
  const income = useLoad(getIncome);
  const terms = useLoad(loadTerms);
  const mobile = useIsMobile();
  const reload = profile.retry;
  // Правку отменили из тоста, пока профиль открыт: показываем, что на сервере.
  useEffect(() => {
    window.addEventListener(PROFILE_CHANGED, reload);
    return () => window.removeEventListener(PROFILE_CHANGED, reload);
  }, [reload]);
  const Screen = mobile ? ProfileMobile : ProfileDesktop;
  return (
    <div
      className={mobile ? 'page two' : 'page mx'}
      data-b640-node={node.code}
      data-b640-section={node.section}
    >
      {mobile ? (
        <LoadState state={profile.state} onRetry={reload} />
      ) : (
        <DesktopLoadState state={profile.state} onRetry={reload} />
      )}
      {profile.state === 'ready' ? (
        <Screen
          view={profile.data}
          status={status}
          income={income.state === 'ready' ? income.data : null}
          terms={terms}
          editId={editId}
          educationId={educationId}
        />
      ) : null}
    </div>
  );
}
