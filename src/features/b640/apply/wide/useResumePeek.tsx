import { useContext, useState, type ReactNode } from 'react';
import { Button, Dialog } from '../../kit';
import { WideApplyView } from '../inlineApply';

/**
 * v2: резюме в колонке стоит листом в пропорции A4, «Открыть» показывает его целиком.
 * Уже 768 px лист и кнопки остаются прежними.
 */
export function useResumePeek(sheet: ReactNode) {
  const wide = useContext(WideApplyView) !== null;
  const [open, setOpen] = useState(false);
  if (!wide || !sheet) return { sheet, button: null, dialog: null };
  return {
    sheet: <div className="ap-peek">{sheet}</div>,
    button: (
      <Button variant="quiet" icon="eye" onClick={() => setOpen(true)}>
        Открыть
      </Button>
    ),
    dialog: (
      <Dialog open={open} onClose={() => setOpen(false)} title="Резюме" className="ap-peek-dialog">
        {sheet}
      </Dialog>
    ),
  };
}
