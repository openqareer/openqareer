import type { NativeSourceConnectionStore } from './nativeSourceConnectionStore';
import type { SourceConnectionController } from './store/sourceConnectionController';

export function createNativeSourceMethods(
  sourceConnections: SourceConnectionController,
  requireCandidate: (candidateId: string) => void,
): NativeSourceConnectionStore {
  return {
    listNativeSourceConnections(candidateId) {
      requireCandidate(candidateId);
      return sourceConnections.list(candidateId);
    },
    findNativeSourceConnectionByDigest(candidateId, platform, importDigest) {
      requireCandidate(candidateId);
      return sourceConnections.findByDigest(candidateId, platform, importDigest);
    },
    deleteNativeSourceConnection(candidateId, platform) {
      requireCandidate(candidateId);
      return sourceConnections.delete(candidateId, platform);
    },
    nativeSourceImportProfile(candidateId, platform) {
      requireCandidate(candidateId);
      return sourceConnections.importProfile(candidateId, platform);
    },
    setNativeSourceImportProfile(candidateId, platform, enabled) {
      requireCandidate(candidateId);
      return sourceConnections.setImportProfile(candidateId, platform, enabled);
    },
  };
}
