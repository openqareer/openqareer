import { useEffect, useSyncExternalStore } from 'react';

import {
  isGeoDirectoryReady,
  loadGeoDirectory,
  subscribeGeoDirectory,
} from '../../../shared/geo/geoDirectory';

export interface GeoDirectoryStatus {
  readonly ready: boolean;
  readonly failed: boolean;
}

/** Грузит справочник географии отдельным чанком; `ready` меняется один раз. */
export function useGeoDirectory(): GeoDirectoryStatus {
  const ready = useSyncExternalStore(subscribeGeoDirectory, isGeoDirectoryReady, () => false);
  const failed = useSyncExternalStore(
    subscribeFailure,
    () => loadFailed,
    () => false,
  );
  useEffect(() => {
    if (ready) return;
    load();
  }, [ready]);
  return { ready, failed };
}

let loadFailed = false;

function setFailed(failed: boolean): void {
  loadFailed = failed;
  for (const listener of failureListeners) listener();
}

/** Сбой загрузки виден в интерфейсе: поле показывает, что справочник мест не загрузился. */
function load(): void {
  loadGeoDirectory().catch(() => setFailed(true));
}

/** «Повторить» у сообщения о справочнике мест. */
export function retryGeoDirectory(): void {
  setFailed(false);
  load();
}
const failureListeners = new Set<() => void>();

function subscribeFailure(listener: () => void): () => void {
  failureListeners.add(listener);
  return () => failureListeners.delete(listener);
}
