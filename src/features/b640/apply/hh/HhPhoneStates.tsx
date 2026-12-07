/** Блоки состояний отправки через hh.ru на 390 (apply.html, g06z). */
import { pluralRu } from '../../../../../shared/pluralRu';
import { Button, Icon, Link } from '../../kit';
import { showHhResponse } from './hhDesktop';
import type { HhSendQuestion } from './hhSendModel';

/** Порядок и тексты макета; о показе резюме — то, что делает hh.ru на самом деле. */
const ASKS: readonly (readonly [HhSendQuestion, string])[] = [
  ['relocation', 'Вакансия в другой стране. Всё равно откликнуться'],
  ['visibility', 'Показать резюме работодателям из другой страны'],
  ['consent', 'Согласен на обработку персональных данных работодателем'],
];

interface HhAsksProps {
  readonly agreed: readonly HhSendQuestion[];
  readonly about: HhSendQuestion;
  readonly ticked: boolean;
  readonly onTick: (ticked: boolean) => void;
}

/**
 * Вопросы, которые hh.ru уже задал: отвеченные отмечены, новый ждёт галочку.
 * Ответ уходит по «Отправить отклик» — сама галочка ничего не отправляет.
 */
export function HhAsks({ agreed, about, ticked, onTick }: HhAsksProps) {
  return (
    <fieldset className="ap-asks">
      <legend className="vh">Не отправлен: hh.ru спрашивает перед откликом</legend>
      {ASKS.filter(([key]) => key === about || agreed.includes(key)).map(([key, text]) => (
        <label key={key}>
          <input
            type="checkbox"
            checked={key === about ? ticked : true}
            disabled={key !== about}
            onChange={(event) => onTick(event.target.checked)}
          />
          <span>{text}</span>
        </label>
      ))}
    </fieldset>
  );
}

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
