/** Блоки состояний отправки через hh.ru на 390 (apply.html, g06z). */
import { pluralRu } from '../../../../../shared/pluralRu';
import { Button, Icon, Link } from '../../kit';
import { showHhResponse } from './hhDesktop';

export function HhSending({ text }: { readonly text: string }) {
  return (
    <div className="ap-waiting" aria-busy="true">
      <p role="status">{text}</p>
      <Button variant="quiet" onClick={() => void showHhResponse()}>
        Открыть окно hh.ru
      </Button>
    </div>
  );
}

export function HhSignIn({ onSignIn }: { readonly onSignIn: () => void }) {
  return (
    <>
      <p className="ap-note-line" role="alert">
        Чтобы отправить отклик, войдите в hh.ru в окне приложения
      </p>
      <div className="actions ap-state">
        <Button onClick={onSignIn}>Войти в hh.ru</Button>
      </div>
    </>
  );
}

/** Дата пишется, только когда она есть у отклика. */
export function HhAlready({ path, date }: { readonly path: string; readonly date?: string }) {
  return (
    <>
      <p className="ap-entry" role="status">
        <b>{date ? `Вы уже откликнулись ${date}` : 'Вы уже откликнулись'}</b>
        Второй отклик hh.ru не примет
      </p>
      <div className="actions ap-state is-link">
        <Link className="btn" to={path}>
          Открыть отклик
        </Link>
      </div>
    </>
  );
}

export function HhFormSent({ answers }: { readonly answers: number }) {
  if (answers === 0) return null;
  return (
    <p className="ap-entry">
      <b>
        <Icon name="check" />
        Анкета отправлена
      </b>
      {`Вместе с откликом, ${pluralRu(answers, ['ответ', 'ответа', 'ответов'])}`}
    </p>
  );
}
