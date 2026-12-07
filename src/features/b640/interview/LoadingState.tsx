import { useNarrowScreen } from '../career/useNarrowScreen';
import './states-390.css';

/** Загрузка: на 390 (галерея g24, g25) — тихая подпись и три полосы, шире — одна строка. */
export function LoadingState(props: {
  readonly text: string;
  /** Своя карточка: вокруг блока карточки нет. */
  readonly card?: boolean;
}) {
  const narrow = useNarrowScreen();
  if (!narrow) {
    return (
      <p className="ls-state" role="status">
        <span>{props.text}</span>
      </p>
    );
  }
  return (
    <div className={props.card ? 'lead iv-skel' : 'iv-skel'} role="status">
      <span>{props.text}</span>
      <i aria-hidden="true" />
      <i aria-hidden="true" />
      <i aria-hidden="true" />
    </div>
  );
}
