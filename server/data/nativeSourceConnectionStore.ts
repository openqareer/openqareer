import type { NativeSourceReceiptInput, StoredNativeSourceConnection } from './candidateStore';

type NativePlatform = NativeSourceReceiptInput['platform'];

/** The candidate's platform connections; part of `CandidateStore`. */
export interface NativeSourceConnectionStore {
  listNativeSourceConnections(candidateId: string): StoredNativeSourceConnection[];
  findNativeSourceConnectionByDigest(
    candidateId: string,
    platform: NativePlatform,
    importDigest: string,
  ): StoredNativeSourceConnection | null;
  deleteNativeSourceConnection(candidateId: string, platform: NativePlatform): boolean;
  /** Импортировать ли профиль: переключатель подключения или выбор до подключения. */
  nativeSourceImportProfile(candidateId: string, platform: NativePlatform): boolean;
  /** B843: `false` — такого подключения нет. */
  setNativeSourceImportProfile(
    candidateId: string,
    platform: NativePlatform,
    enabled: boolean,
  ): boolean;
}
