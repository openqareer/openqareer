import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * B841: `tauri-plugin-shell` adds its own click handler on `body` for `target="_blank"` links. It
 * runs before our document interceptor, cancels the click and calls `plugin:shell|open`. Without
 * that permission every external link in the .app does nothing.
 */
describe('desktop capability for external links', () => {
  it('lets the main window open links the shell plugin takes over', () => {
    const capability = JSON.parse(readFileSync('src-tauri/capabilities/default.json', 'utf8')) as {
      readonly windows: readonly string[];
      readonly permissions: readonly unknown[];
    };

    expect(capability.windows).toEqual(['main']);
    expect(capability.permissions).toContain('shell:allow-open');
  });
});
