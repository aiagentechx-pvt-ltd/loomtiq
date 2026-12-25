// @vitest-environment jsdom
import axe from 'axe-core';
import { renderSignInPage } from './sign-in-page.js';

/** Prefer the browser colour scheme so axe contrast uses light or dark tokens. */
function setColorScheme(scheme: 'light' | 'dark'): void {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: (query: string) => ({
      matches: scheme === 'dark' && query.includes('prefers-color-scheme: dark'),
      media: query,
      onchange: null,
      addListener: () => undefined,
      removeListener: () => undefined,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      dispatchEvent: () => false,
    }),
  });
}

describe('sign-in page accessibility', () => {
  it('#1412 TC9 gives every field, icon and landmark a valid name and role', async () => {
    // Everything the page can show. jsdom has no layout, so contrast is checked in a real browser.
    const page = renderSignInPage({
      product: 'loomtiq',
      brand: {
        tagLine: 'Plant operations',
        eyebrow: 'Dock · Store',
        headline: 'From dock to floor,',
        headlineAccent: 'one thread.',
        lead: 'Every carton traced.',
        steps: [{ icon: 'document', name: 'Notice', caption: 'Sent ahead' }],
        loopLabel: 'Two-way sync',
        chipsLabel: 'Built for plants in',
        chips: ['North'],
      },
      notices: ['Stock count on Monday.'],
      environment: 'Staging',
      keepSignedInAllowed: true,
    });
    document.open();
    document.write(page);
    document.close();

    for (const scheme of ['light', 'dark'] as const) {
      setColorScheme(scheme);
      const results = await axe.run(document.body, { resultTypes: ['violations'] });
      expect(
        results.violations,
        `${scheme}: ${JSON.stringify(results.violations, null, 2)}`,
      ).toEqual([]);
    }
  });
});
