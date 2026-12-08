import { useState, type ReactNode } from 'react';
import { Button, Dialog } from '../../kit';
import { useOnePage } from '../inlineApply';

/**
 * v2: на странице отклика резюме стоит превью листа, «Открыть» показывает его целиком.
 * На отдельном шаге и в листе резюме видно полностью.
 */
export function useResumePeek(sheet: ReactNode) {
  const onePage = useOnePage();
  const [open, setOpen] = useState(false);
  if (!onePage || !sheet) return { sheet, button: null, dialog: null };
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
