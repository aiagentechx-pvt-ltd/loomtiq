import type { SignInBrand, SignInBrandIcon } from './env.js';

/**
 * AUTH-01 brand panel for the IAM sign-in page: theme colour tokens (kept in step with
 * `platform/ui/src/theme/palette.ts`), panel CSS, icons and markup from `IAM_SIGN_IN_BRAND`.
 * Lives apart from `sign-in-page.ts` so loomtiq's growth is not hidden behind that file's
 * seeded length baseline. IAM must not import `@loomtiq/ui`.
 */

const escape = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const brandIcons: Record<SignInBrandIcon, string> = {
  truck: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="1" y="7" width="13" height="10" rx="1"/><path d="M14 10h4l3 3v4h-7"/><circle cx="5.5" cy="18.5" r="1.5"/><circle cx="17.5" cy="18.5" r="1.5"/></svg>`,
  gate: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20V6l8-3 8 3v14"/><path d="M4 10h16"/><path d="M12 3v17"/><path d="M9 14h.01M15 14h.01"/></svg>`,
  box: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 8l-9-5-9 5v8l9 5 9-5V8z"/><path d="M3.3 7.7 12 12l8.7-4.3"/><path d="M12 22V12"/></svg>`,
  check: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m8 12 2.5 2.5L16 9"/></svg>`,
  shelf: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/><path d="M6 6v12M18 6v12"/></svg>`,
  scissors: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4 8.12 15.88M14.47 14.48 20 20M8.12 8.12 12 12"/></svg>`,
};

/** Theme tokens and brand-panel rules. Concatenated ahead of the form CSS in the page. */
export const brandPanelCss = `
    :root {
      color-scheme: light;
      /* Colours match platform/ui/src/theme/palette.ts (copied; no product ui import). */
      --lq-page: #F3F5F7;
      --lq-page-text: #5B6873;
      --lq-page-strong: #1F2A33;
      --lq-page-line: #DFE5EA;
      --lq-brand-bg: #034F63;
      --lq-brand-text: #E4F2F7;
      --lq-brand-strong: #FFFFFF;
      --lq-brand-marker: #7FD8F0;
      --lq-brand-line: rgb(228 242 247 / 0.28);
      --lq-color-surface: #FFFFFF;
      --lq-color-text-base: #1F2A33;
      --lq-color-text-secondary: #5B6873;
      --lq-color-control-border: #858F97;
      --lq-color-primary: #1B6688;
      --lq-color-primary-hover: #0E4A64;
      --lq-color-on-primary: #FFFFFF;
      --lq-color-error: #A3262A;
      --lq-color-error-soft: #FBE7E7;
      --lq-color-error-border: #E8B6B7;
      --lq-color-info-soft: #E3F1F8;
      --lq-color-info-border: #6DB8D0;
      --lq-color-warn-soft: #FDF1DC;
      --lq-color-warn-border: #B7791F;
      --lq-color-warn: #8A5300;
      --lq-color-marker: #7FD8F0;
      --lq-dot: #1D6B3A;
      /* System stack only: IAM must not fetch fonts or import the product ui / fontsource. */
      --lq-font-family: "Nunito Variable", Nunito, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --lq-page: #0F1C22;
        --lq-page-text: #A8B4BC;
        --lq-page-strong: #E8EEF2;
        --lq-page-line: rgb(168 180 188 / 0.25);
        --lq-color-surface: #182830;
        --lq-color-text-base: #E8EEF2;
        --lq-color-text-secondary: #A8B4BC;
        --lq-color-control-border: #7A8B96;
        --lq-color-error-soft: #3F2528;
        --lq-color-error-border: #A3262A;
        --lq-color-info-soft: #163847;
        --lq-color-info-border: #247FA4;
        --lq-color-warn-soft: #3A2E1C;
        --lq-color-warn-border: #B7791F;
        --lq-dot: #7BCF9A;
      }
    }
    .brand-panel {
      flex: 1 1 58%;
      display: flex;
      flex-direction: column;
      gap: 28px;
      padding: 40px 48px;
      color: var(--lq-brand-text);
      background-color: var(--lq-brand-bg);
      background-image:
        repeating-linear-gradient(135deg, transparent, transparent 11px, rgb(255 255 255 / 0.03) 11px, rgb(255 255 255 / 0.03) 12px),
        repeating-linear-gradient(45deg, transparent, transparent 11px, rgb(255 255 255 / 0.025) 11px, rgb(255 255 255 / 0.025) 12px);
    }
    .brand-top {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: 8px 16px;
    }
    .brand-product {
      margin: 0;
      font-size: 20px;
      line-height: 28px;
      font-weight: 600;
      color: var(--lq-brand-strong);
    }
    .brand-tag {
      margin: 0;
      font-size: 13px;
      line-height: 20px;
      color: var(--lq-brand-text);
    }
    .brand-copy { display: flex; flex-direction: column; gap: 12px; max-width: 36rem; }
    .brand-eyebrow {
      margin: 0;
      font-size: 12px;
      line-height: 16px;
      font-weight: 600;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--lq-brand-marker);
    }
    .brand-headline {
      margin: 0;
      font-size: 44px;
      line-height: 52px;
      font-weight: 600;
      letter-spacing: -0.02em;
      color: var(--lq-brand-strong);
    }
    .brand-lead { margin: 0; font-size: 16px; line-height: 24px; color: var(--lq-brand-text); }

    .thread { display: flex; flex-direction: column; gap: 16px; margin-top: auto; }
    .thread-steps {
      display: flex;
      align-items: flex-start;
      gap: 0;
      position: relative;
    }
    .thread-step {
      flex: 1 1 0;
      min-width: 0;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
      text-align: center;
      position: relative;
      z-index: 1;
    }
    .thread-icon {
      width: 44px;
      height: 44px;
      display: flex;
      align-items: center;
      justify-content: center;
      border-radius: 10px;
      background: rgb(255 255 255 / 0.08);
      color: var(--lq-brand-marker);
      border: 1px solid var(--lq-brand-line);
    }
    .thread-icon svg { width: 22px; height: 22px; }
    .thread-name {
      margin: 0;
      font-size: 13px;
      line-height: 18px;
      font-weight: 600;
      color: var(--lq-brand-strong);
    }
    .thread-caption {
      margin: 0;
      font-size: 12px;
      line-height: 16px;
      color: var(--lq-brand-text);
    }
    .thread-rail {
      position: absolute;
      left: 8%;
      right: 8%;
      top: 22px;
      height: 2px;
      background: var(--lq-brand-line);
      z-index: 0;
      overflow: visible;
    }
    .thread-dot {
      position: absolute;
      top: 50%;
      left: 0;
      width: 8px;
      height: 8px;
      margin-top: -4px;
      margin-left: -4px;
      border-radius: 9999px;
      background: var(--lq-brand-marker);
      box-shadow: 0 0 0 3px rgb(228 189 115 / 0.25);
    }
    .thread-loop {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      align-self: flex-start;
      padding: 6px 12px;
      border: 1px dashed var(--lq-brand-line);
      border-radius: 9999px;
      font-size: 12px;
      line-height: 16px;
      color: var(--lq-brand-text);
    }
    .brand-chips {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: 8px;
    }
    .brand-chip {
      padding: 6px 12px;
      border-radius: 9999px;
      border: 1px solid var(--lq-brand-line);
      font-size: 12px;
      line-height: 16px;
      color: var(--lq-brand-text);
      background: rgb(255 255 255 / 0.04);
    }
    @container signin (max-width: 1279px) {
      .brand-panel { flex: 1 1 53%; padding: 32px 36px; }
      .brand-headline { font-size: 40px; line-height: 48px; }
      .thread-caption { display: none; }
    }
    @container signin (max-width: 899px) {
      .brand-panel {
        flex: none;
        width: 100%;
        padding: 24px 20px;
        gap: 16px;
      }
      .brand-lead { display: none; }
      .brand-headline { font-size: 28px; line-height: 36px; }
      .thread-caption { display: none; }
    }
    /* Phone width: the brand panel is a short band with the product name only. */
    @container signin (max-width: 599px) {
      .brand-panel { padding: 16px 20px; }
      .brand-copy, .thread, .brand-chips { display: none; }
    }
    @media (prefers-reduced-motion: no-preference) {
      .thread-dot { animation: thread-run 7s linear infinite; }
      @keyframes thread-run {
        from { left: 0%; }
        to { left: 100%; }
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .thread-dot { left: 40%; animation: none; }
    }
`;

function brandCopyHtml(brand: SignInBrand): string {
  const parts: string[] = [];
  if (brand.eyebrow !== undefined) {
    parts.push(`<p class="brand-eyebrow">${escape(brand.eyebrow)}</p>`);
  }
  if (brand.headline !== undefined) {
    parts.push(`<p class="brand-headline">${escape(brand.headline)}</p>`);
  }
  if (brand.lead !== undefined) {
    parts.push(`<p class="brand-lead">${escape(brand.lead)}</p>`);
  }
  if (parts.length === 0) {
    return '';
  }
  return `<div class="brand-copy">${parts.join('')}</div>`;
}

function brandThreadHtml(brand: SignInBrand): string {
  const steps = brand.steps ?? [];
  if (steps.length === 0) {
    return '';
  }
  const stepHtml = steps
    .map(
      (step) => `<div class="thread-step">
          <div class="thread-icon">${brandIcons[step.icon]}</div>
          <p class="thread-name">${escape(step.name)}</p>
          <p class="thread-caption">${escape(step.caption)}</p>
        </div>`,
    )
    .join('');
  const loop =
    brand.loopLabel !== undefined
      ? `<div class="thread-loop">${escape(brand.loopLabel)}</div>`
      : '';
  return `<div class="thread" aria-hidden="true">
        <div class="thread-steps">
          <div class="thread-rail"><span class="thread-dot"></span></div>
          ${stepHtml}
        </div>
        ${loop}
      </div>`;
}

function brandChipsHtml(brand: SignInBrand): string {
  const chips = brand.chips ?? [];
  if (chips.length === 0) {
    return '';
  }
  return `<div class="brand-chips">${chips
    .map((chip) => `<span class="brand-chip">${escape(chip)}</span>`)
    .join('')}</div>`;
}

/** Left-hand brand panel: product name, optional `IAM_SIGN_IN_BRAND` copy, steps and chips. */
export function renderBrandPanel(product: string, brand: SignInBrand | null | undefined): string {
  const tagLine =
    brand?.tagLine !== undefined ? `<p class="brand-tag">${escape(brand.tagLine)}</p>` : '';
  const copy = brand !== null && brand !== undefined ? brandCopyHtml(brand) : '';
  const thread = brand !== null && brand !== undefined ? brandThreadHtml(brand) : '';
  const chipsHtml = brand !== null && brand !== undefined ? brandChipsHtml(brand) : '';
  return `<aside class="brand-panel">
      <div class="brand-top">
        <p class="brand-product">${escape(product)}</p>
        ${tagLine}
      </div>
      ${copy}
      ${thread}
      ${chipsHtml}
    </aside>`;
}
