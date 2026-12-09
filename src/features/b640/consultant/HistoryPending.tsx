import { useEffect, useState } from 'react';
import { getCandidate } from '../../coach/candidateSnapshotApi';
import { useIsMobile } from '../kit/useMediaQuery';
import { PendingBanner } from './DialogView';
import { proposedFacts } from './model';
import type { PanelView } from './panelRoute';

interface Props {
  readonly to: string;
  readonly onOpen: () => void;
}

interface HistoryPendingProps {
  readonly view: PanelView;
  readonly pathOf: (view: PanelView) => string;
  readonly onView: (view: PanelView) => void;
}

function Banner({ to, onOpen }: Props) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    let active = true;
    getCandidate()
      .then((snapshot) => active && setCount(proposedFacts(snapshot.memory).length))
      // Без снимка плашки нет: список разговоров читается отдельно и показывает свои ошибки.
      .catch(() => active && setCount(0));
    return () => {
      active = false;
    };
  }, []);
  return count > 0 ? <PendingBanner count={count} to={to} onOpen={onOpen} /> : null;
}

/** Макет 390: над списком разговоров та же плашка записей на проверку, что в разговоре. */
export function HistoryPending({ view, pathOf, onView }: HistoryPendingProps) {
  const mobile = useIsMobile();
  if (!mobile || view.kind !== 'history') return null;
  return <Banner to={pathOf({ kind: 'review' })} onOpen={() => onView({ kind: 'review' })} />;
}
