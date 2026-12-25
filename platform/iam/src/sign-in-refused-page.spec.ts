// @vitest-environment jsdom
import axe from 'axe-core';
import { renderRefusedPage } from './sign-in-refused-page.js';

describe('refused sign-in page', () => {
  const html = renderRefusedPage({
    product: 'loomtiq',
    brand: { headline: 'From dock to <floor>,', headlineAccent: 'one thread.' },
  });

  it('#1686 TC2 says what to do and links to the same address, without a script', () => {
    const page = new DOMParser().parseFromString(html, 'text/html');
    expect(page.documentElement.lang).toBe('en');
    expect([...page.querySelectorAll('h1')].map((heading) => heading.textContent)).toEqual([
      'The sign-in page is busy',
    ]);
    expect(page.querySelector('.intro')?.textContent).toBe('Wait a minute, then try again.');
    const link = page.querySelector('main a');
    expect(link?.textContent).toBe('Try again');
    // An empty address is the page's own, with the signed request in its query.
    expect(link?.getAttribute('href')).toBe('');
    expect(page.querySelector('script, form')).toBeNull();
  });

  it('#1686 TC2 has the brand panel of the sign-in page, escaped', () => {
    expect(html).toContain('From dock to &lt;floor&gt;,');
    expect(html).toContain('<title>The sign-in page is busy · loomtiq</title>');
  });

  it('#1686 TC3 has no accessibility violations', async () => {
    document.open();
    document.write(html);
    document.close();
    // jsdom has no layout, so contrast is checked in a real browser.
    const results = await axe.run(document.body, { resultTypes: ['violations'] });
    expect(results.violations).toEqual([]);
  });
});
