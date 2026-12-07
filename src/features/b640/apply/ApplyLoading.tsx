import { Button, StatusLine } from '../kit';

export function LoadingApply() {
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
