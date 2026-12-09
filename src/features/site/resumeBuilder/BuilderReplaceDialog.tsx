import '../../b640/styles';
import './builderReplaceDialog.css';
import { ReplaceConfirm } from '../../b640/profile/ReplaceConfirm';
import type { PendingReplace } from './usePendingProfileSave';

/**
 * Окно кабинета на публичной странице: его стили действуют только под `.b640`, а обёртка
 * не занимает места в раскладке сайта. Грузится, только когда окно нужно.
 */
export default function BuilderReplaceDialog({ replace }: { readonly replace: PendingReplace }) {
  return (
    <div className="b640 rbp-replace">
      <ReplaceConfirm
        places={replace.places}
        from="конструктора"
        onCancel={replace.onCancel}
        onReplace={replace.onReplace}
      />
    </div>
  );
}
