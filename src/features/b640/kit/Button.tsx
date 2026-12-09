import { createContext, useContext, type ButtonHTMLAttributes } from 'react';
import { Icon, type IconName } from './Icon';

export type ButtonVariant = 'default' | 'primary' | 'quiet' | 'danger';

export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'className'> {
  readonly variant?: ButtonVariant;
  readonly size?: 'md' | 'sm';
  readonly icon?: IconName;
  /** Ожидание на месте действия: кнопка занята и недоступна. */
  readonly busy?: boolean;
}

const VARIANT_CLASS: Record<ButtonVariant, string> = {
  default: '',
  primary: 'is-primary',
  quiet: 'is-quiet',
  danger: 'is-danger',
};

export function buttonClass(variant: ButtonVariant, size: 'md' | 'sm'): string {
  return ['btn', VARIANT_CLASS[variant], size === 'sm' ? 'is-sm' : ''].filter(Boolean).join(' ');
}

/** Внутри блока главная кнопка на экране уже есть: свои `primary` рисуются обычными (g06s). */
export const PrimaryDemoted = createContext(false);

/** Класс главной ссылки-кнопки; внутри `PrimaryDemoted` она обычная. */
export function usePrimaryClass(): string {
  return buttonClass(useContext(PrimaryDemoted) ? 'default' : 'primary', 'md');
}

export function Button({
  variant = 'default',
  size = 'md',
  icon,
  busy = false,
  type = 'button',
  disabled,
  children,
  ...rest
}: ButtonProps) {
  const demoted = useContext(PrimaryDemoted) && variant === 'primary';
  return (
    <button
      {...rest}
      type={type}
      className={buttonClass(demoted ? 'default' : variant, size)}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
    >
      {icon ? <Icon name={busy ? 'hourglass' : icon} /> : null}
      {children}
    </button>
  );
}
