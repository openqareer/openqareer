import { afterEach, describe, expect, it, vi } from 'vitest';
import { atsBoardSource } from './atsBoardSources';
import { directoryBoard } from './companyDirectorySources';

afterEach(() => vi.unstubAllGlobals());

/**
 * The plan runs for ~100k companies before the server listens. `new URL('')`
 * throws each time, and that alone pushed startup past the 180 s deploy window.
 */
describe('board planning does not parse absent addresses', () => {
  it('never hands an empty string to the URL constructor', () => {
    const empty: unknown[] = [];
    const Real = URL;
    class Spy extends Real {
      constructor(input: string | URL, base?: string | URL) {
        if (!input) empty.push(input);
        super(input, base);
      }
    }
    vi.stubGlobal('URL', Spy);

    directoryBoard({
      companyKey: 'a',
      companyName: 'A',
      websiteUrl: null,
      careersUrl: null,
      linkedinOrgId: null,
      atsProvider: null,
      atsSlug: null,
    });
    atsBoardSource({
      company: 'A',
      provider: 'greenhouse',
      board: 'a',
      jobs: 0,
      observedAt: '',
      lists: [],
    });

    expect(empty).toEqual([]);
  });
});
