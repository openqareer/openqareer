import { useEffect, useState } from 'react';
import { markNotificationRead } from '../../notifications/notificationsApi';
import { useNarrowScreen } from '../career/useNarrowScreen';
import { Icon, Link } from '../kit';
import { buildNodePath } from '../routes';
import { listB640Notifications } from './b640NotificationsApi';
import { interviewToast, type InterviewToastView } from './interviewToastModel';

function Toast() {
  const [view, setView] = useState<InterviewToastView | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    listB640Notifications({ category: 'invitations', signal: controller.signal }).then(
      (page) => setView(interviewToast(page, new Date())),
      // Напоминание дублирует колокольчик: сбой чтения не мешает «Сегодня».
      () => undefined,
    );
    return () => controller.abort();
  }, []);
  if (!view) return null;
  const close = () => {
    setView(null);
    // Не отметилось прочитанным — уведомление останется в колокольчике и покажется снова.
    void Promise.all(view.ids.map((id) => markNotificationRead(id))).catch(() => undefined);
  };
  return (
    <aside className="iv-toast" role="status" aria-labelledby="iv-toast-title">
      <div className="iv-toast-t">
        <b id="iv-toast-title">{view.title}</b>
        {view.role ? <span>{view.role}</span> : null}
        {view.when ? <span className="num">{view.when}</span> : null}
      </div>
      <button type="button" className="iv-toast-x" aria-label="Закрыть уведомление" onClick={close}>
        <Icon name="close" />
      </button>
      <Link
        className="btn"
        to={buildNodePath(view.after ? 'i04' : 'i01', {
          responseId: view.after ? 'latest' : 'next',
        })}
      >
        {view.after ? 'Разобрать' : 'Подготовиться'}
      </Link>
    </aside>
  );
}

/** Напоминание об интервью в начале «Сегодня» на 390 (макеты g24p, g24v). */
export function InterviewToast() {
  return useNarrowScreen() ? <Toast /> : null;
}
