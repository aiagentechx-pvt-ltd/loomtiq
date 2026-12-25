import type { SignInBrand } from './env.js';
import { renderBrandPanel } from './sign-in-brand-panel.js';
import { escapeHtml, signInPageCss } from './sign-in-page.js';

const text = {
  title: 'The sign-in page is busy',
  body: 'Wait a minute, then try again.',
  again: 'Try again',
};

const refusedCss = `
    /* A link that looks like the submit button; there the form gives the space above it. */
    main .submit { margin-top: 24px; text-decoration: none; }
`;

/**
 * What a person sees when their address has loaded the sign-in page too often: the same page with a
 * sentence in place of the form. It is the same for everyone, so the server builds it once. Never
 * add anything of a customer or a person: that would need the database, which the limit protects.
 */
export function renderRefusedPage(options: { product: string; brand: SignInBrand | null }): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="color-scheme" content="light dark" />
  <title>${escapeHtml(text.title)} · ${escapeHtml(options.product)}</title>
  <style>${signInPageCss}${refusedCss}  </style>
</head>
<body>
  <div class="shell">
    ${renderBrandPanel(options.product, options.brand)}
    <div class="form-panel">
      <main>
        <h1>${escapeHtml(text.title)}</h1>
        <p class="intro">${escapeHtml(text.body)}</p>
        <!-- An empty address loads this one again, with the signed request in its query. -->
        <a class="submit" href="">${escapeHtml(text.again)}</a>
      </main>
    </div>
  </div>
</body>
</html>
`;
}
