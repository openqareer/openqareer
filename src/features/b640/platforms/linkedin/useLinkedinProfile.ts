import { useState } from 'react';
import type { LinkedinOffer, LinkedinSectionView } from '../../../../../shared/b640LinkedinProfile';
import { markOffersDone } from './linkedinProfileApi';
import { pendingKeys, withDone, withOffer } from './profileSectionModel';

export interface OfferHandlers {
  readonly onDone: (key: string) => Promise<void>;
  readonly onVariant: (offer: LinkedinOffer) => void;
  readonly locked: boolean;
}

/** Разделы a03 и отметки «Выполнено»: по одной и «все». */
export function useProfile(initial: readonly LinkedinSectionView[]) {
  const [sections, setSections] = useState<readonly LinkedinSectionView[]>(initial);
  const [allBusy, setAllBusy] = useState(false);
  const [allFailed, setAllFailed] = useState(false);
  const done = async (keys: readonly string[]) => {
    const result = await markOffersDone(keys);
    setSections((previous) => withDone(previous, result.done));
  };
  const handlers: OfferHandlers = {
    onDone: (key) => done([key]),
    onVariant: (offer) => setSections((previous) => withOffer(previous, offer)),
    locked: allBusy,
  };
  async function doneAll() {
    setAllBusy(true);
    setAllFailed(false);
    try {
      await done(pendingKeys(sections));
    } catch {
      setAllFailed(true);
    } finally {
      setAllBusy(false);
    }
  }
  return { sections, handlers, allBusy, allFailed, doneAll };
}
