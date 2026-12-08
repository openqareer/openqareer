import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useHhResumes, type HhPicker, type HhResumesState } from './useHhResumes';

interface Shared {
  readonly resumes: HhResumesState;
  /** Какая часть страницы открыла лист выбора. */
  readonly opener: string | null;
  readonly setOpener: (id: string) => void;
}

const SharedContext = createContext<Shared | null>(null);
const CLOSED: HhPicker = { kind: 'closed' };

/**
 * Колонка резюме и отправка стоят на одной странице: резюме у них одно. Иначе отклик уходит
 * прежним резюме после смены в колонке, а окно hh.ru читают двое сразу.
 */
export function SharedHhResumes({
  vacancyId,
  children,
}: {
  readonly vacancyId: string;
  readonly children: ReactNode;
}) {
  const resumes = useHhResumes(vacancyId);
  const [opener, setOpener] = useState<string | null>(null);
  return (
    <SharedContext.Provider value={{ resumes, opener, setOpener }}>
      {children}
    </SharedContext.Provider>
  );
}

type Render = (resumes: HhResumesState) => ReactNode;

function FromPage({ shared, children }: { readonly shared: Shared; readonly children: Render }) {
  const id = useId();
  const { resumes, opener, setOpener } = shared;
  // Часть, открытая после сбоя загрузки, запрашивает список ещё раз — как отдельный шаг раньше.
  const checked = useRef(false);
  useEffect(() => {
    if (checked.current) return;
    checked.current = true;
    if (resumes.failed) resumes.reload();
  }, [resumes]);
  return children({
    ...resumes,
    picker: opener === id ? resumes.picker : CLOSED,
    openPicker: () => {
      setOpener(id);
      resumes.openPicker();
    },
  });
}

function Own({ vacancyId, children }: { readonly vacancyId: string; readonly children: Render }) {
  return children(useHhResumes(vacancyId));
}

/** Резюме страницы, а вне неё (лист на 390) — своё. */
export function WithHhResumes({
  vacancyId,
  children,
}: {
  readonly vacancyId: string;
  readonly children: Render;
}) {
  const shared = useContext(SharedContext);
  if (shared) return <FromPage shared={shared}>{children}</FromPage>;
  return <Own vacancyId={vacancyId}>{children}</Own>;
}
