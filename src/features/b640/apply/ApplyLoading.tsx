import { Button, StatusLine } from '../kit';
import { useStateCopy } from './wide/useStateCopy';

export function LoadingApply() {
  const mobile = useStateCopy();
  if (mobile) {
    return (
      <div className="ap-loading" role="status" aria-busy="true">
        <p>Загружаем отклик</p>
        <span aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
      </div>
    );
  }
  return (
    <p className="ls-state" role="status">
      Загружаем отклик…
    </p>
  );
}

export function LoadFailed({ text, onRetry }: { readonly text: string; readonly onRetry: () => void }) {
  return (
    <StatusLine
      state="err"
      text={text}
      action={
        <Button size="sm" onClick={onRetry}>
          Повторить
        </Button>
      }
    />
  );
}
