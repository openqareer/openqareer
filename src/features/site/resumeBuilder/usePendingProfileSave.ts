import { useCallback, useEffect, useRef, useState } from 'react';
import { replaceableProfile } from '../../resume/replaceableProfile';
import { saveBuilderResumeToProfile } from './resumeBuilderApi';
import { writeBuilderState, type StoredBuilderState, type ExportFormat } from './resumeBuilderStorage';

export interface PendingReplace {
  /** Мест работы в профиле, который заменится. */
  readonly places: number;
  readonly onReplace: () => void;
  readonly onCancel: () => void;
}

/**
 * Back from sign-up: the profile gets the resume once, then the asked-for file downloads.
 * A filled profile is replaced only after the candidate agrees; «Отмена» keeps it and
 * still downloads the file.
 */
export function usePendingProfileSave(
  signedIn: boolean,
  stored: StoredBuilderState | null | undefined,
  download: (format: ExportFormat) => Promise<void>,
  setNotice: (notice: string) => void,
): PendingReplace | null {
  const handled = useRef(false);
  const [places, setPlaces] = useState<number | null>(null);

  const finish = useCallback(
    async (write: boolean) => {
      if (!stored?.pendingExport) return;
      setPlaces(null);
      try {
        if (write) await saveBuilderResumeToProfile(stored.resume);
        writeBuilderState({ resume: stored.resume, template: stored.template });
        if (write) setNotice('Резюме сохранено в профиле, источник — «конструктор резюме».');
        await download(stored.pendingExport);
      } catch (reason) {
        setNotice(
          reason instanceof Error && reason.message
            ? reason.message
            : 'Резюме пока не сохранилось в профиле. Попробуйте скачать ещё раз.',
        );
      }
    },
    [download, setNotice, stored],
  );

  useEffect(() => {
    if (!signedIn || handled.current || !stored?.pendingExport) return;
    handled.current = true;
    void replaceableProfile().then((count) => {
      if (count === null) void finish(true);
      else setPlaces(count);
    });
  }, [finish, signedIn, stored]);

  if (places === null) return null;
  return { places, onReplace: () => void finish(true), onCancel: () => void finish(false) };
}
