import { Icon } from '../kit';

/** g09z «Не сохранилось»: что не записалось и повтор той же формы. */
export function SaveFailed({ text }: { readonly text: string }) {
  return (
    <p className="err mx-failed" role="alert">
      <Icon name="warn" />
      {text}
      <button className="btn is-line" type="submit">
        Повторить
      </button>
    </p>
  );
}
