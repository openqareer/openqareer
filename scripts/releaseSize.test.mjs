import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  assertReleaseFits,
  RELEASE_UNPACKED_LIMIT_BYTES,
  unpackedBytesOf,
} from './releaseSize.mjs';

describe('release size', () => {
  const dirs = [];
  const dist = () => {
    const dir = mkdtempSync(join(tmpdir(), 'release-size-'));
    dirs.push(dir);
    mkdirSync(join(dir, 'chunks'));
    writeFileSync(join(dir, 'server.mjs'), 'a'.repeat(10));
    writeFileSync(join(dir, 'chunks', 'shared.mjs'), 'b'.repeat(5));
    return dir;
  };
  afterEach(() => dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })));

  it('uses the same limit as the activation script on the host', () => {
    const activate = readFileSync('deploy/openqareer-activate', 'utf8');
    expect(activate).toContain(`"$unpacked_bytes" -le ${RELEASE_UNPACKED_LIMIT_BYTES}`);
  });

  it('counts the bytes of files in every folder', () => {
    expect(unpackedBytesOf(dist())).toBe(15);
  });

  it('accepts a release at the limit', () => {
    expect(() => assertReleaseFits(dist(), 15)).not.toThrow();
  });

  it('fails the build when the release would be refused by the host', () => {
    expect(() => assertReleaseFits(dist(), 14)).toThrow(/15 bytes.*14/);
  });
});
