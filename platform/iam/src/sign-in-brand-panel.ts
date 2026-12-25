import type { SignInBrand, SignInBrandIcon } from './env.js';

/**
 * AUTH-01 brand panel for the IAM sign-in page: colour tokens (light from
 * `design/screens`, dark from the kit), panel CSS, icons and markup from `IAM_SIGN_IN_BRAND`.
 * Lives apart from `sign-in-page.ts` so loomtiq's growth is not hidden behind that file's
 * seeded length baseline. IAM must not import `@loomtiq/ui`.
 */

const escape = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const brandIcons: Record<SignInBrandIcon, string> = {
  document: `<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 12h7M9 16h5"/>`,
  truck: `<path d="M2.5 6.5h11v9.5h-11zM13.5 10h4.5l3 3.2V16h-7.5"/><circle cx="6.5" cy="17.5" r="1.9"/><circle cx="17" cy="17.5" r="1.9"/>`,
  gate: `<path d="M4 20V6l8-3 8 3v14"/><path d="M4 10h16"/><path d="M12 3v17"/><path d="M9 14h.01M15 14h.01"/>`,
  box: `<path d="M3 7.5 12 3l9 4.5v9L12 21l-9-4.5z"/><path d="m3 7.5 9 4.5 9-4.5M12 12v9"/>`,
  check: `<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5M7.8 10.6l2 2 3.6-3.6"/>`,
  shelf: `<rect x="3" y="3.5" width="18" height="17" rx="1.5"/><path d="M3 9.2h18M3 14.8h18M9 3.5v17"/>`,
  scissors: `<circle cx="6" cy="7" r="3"/><circle cx="6" cy="17" r="3"/><path d="M8.6 8.6 20 18.5M8.6 15.4 20 5.5"/>`,
};

/** The product mark of the approved design: a woven thread. */
const brandMark = `<svg viewBox="0 0 32 32" class="brand-mark" aria-hidden="true"><rect width="32" height="32" rx="9" fill="var(--lq-brand-marker)"/><g fill="none" stroke-linecap="round"><path d="M7 11.5h18M7 20.5h18" stroke="var(--lq-brand-bg)" stroke-width="3"/><path d="M11.5 7v18M20.5 7v18" stroke="var(--lq-brand-marker)" stroke-width="6.5"/><path d="M11.5 7v18M20.5 7v18" stroke="var(--lq-brand-bg)" stroke-width="3"/><path d="M17.5 11.5h6M8.5 20.5h6" stroke="var(--lq-brand-marker)" stroke-width="6.5"/><path d="M17 11.5h8M7 20.5h8" stroke="var(--lq-brand-bg)" stroke-width="3"/></g></svg>`;

const loopIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9h13l-3-3M20 15H7l3 3"/></svg>`;

/** Theme tokens and brand-panel rules. Concatenated ahead of the form CSS in the page. */
export const brandPanelCss = `
    :root {
      color-scheme: light;
      /* Written out here, because IAM must not import the product ui. The page and form colours are
         those of the screens in design/screens, with a darker field border for contrast. */
      --lq-page: #F3F5F7;
      --lq-page-text: #5B6873;
      --lq-page-strong: #1F2A33;
      --lq-page-line: #DFE5EA;
      /* The brand panel, from design/screens/AUTH-SignIn.dc.html. */
      --lq-brand-bg: #04404F;
      --lq-brand-text: #E6F4F8;
      --lq-brand-lead: #CFE6EE;
      --lq-brand-quiet: #A9CFDB;
      --lq-brand-strong: #FFFFFF;
      --lq-brand-marker: #7FD8F0;
      --lq-brand-tile: #0A5466;
      --lq-brand-line: rgb(127 216 240 / 0.4);
      --lq-brand-chip-line: rgb(169 207 219 / 0.45);
      /* The form. */
      --lq-color-surface: #FFFFFF;
      --lq-color-text-base: #1F2A33;
      --lq-color-text-secondary: #5B6873;
      --lq-color-control-border: #858F97;
      --lq-color-primary: #1B6688;
      --lq-color-submit: #034F63;
      --lq-color-submit-hover: #023B4A;
      --lq-color-check: #034F63;
      --lq-color-focus: #2580A5;
      --lq-color-focus-ring: rgb(37 128 165 / 0.18);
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
        --lq-color-primary: #7DD5E1;
        --lq-color-submit: #1B6688;
        --lq-color-submit-hover: #0E4A64;
        --lq-color-check: #7DD5E1;
        --lq-color-focus: #7DD5E1;
        --lq-color-focus-ring: rgb(125 213 225 / 0.18);
        --lq-color-error: #FFB2B5;
        --lq-color-warn: #F8B785;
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
      justify-content: space-between;
      gap: 32px;
      padding: 40px 56px 32px;
      color: var(--lq-brand-text);
      background-color: var(--lq-brand-bg);
      background-image:
        repeating-linear-gradient(0deg, rgb(255 255 255 / 0.045) 0 1px, transparent 1px 9px),
        repeating-linear-gradient(90deg, rgb(255 255 255 / 0.045) 0 1px, transparent 1px 9px);
    }
    .brand-top { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 10px; }
    .brand-mark { flex: none; width: 34px; height: 34px; }
    .brand-product {
      margin: 0;
      font-size: 22px;
      line-height: 28px;
      font-weight: 900;
      letter-spacing: -0.01em;
      color: var(--lq-brand-strong);
    }
    .brand-tag {
      margin: 0;
      padding-left: 10px;
      border-left: 1px solid var(--lq-brand-chip-line);
      font-size: 12px;
      line-height: 16px;
      font-weight: 700;
      color: var(--lq-brand-quiet);
    }
    .brand-story { display: flex; flex-direction: column; gap: 56px; margin-block: auto; }
    .brand-copy { display: flex; flex-direction: column; gap: 16px; max-width: 720px; }
    .brand-eyebrow {
      margin: 0;
      font-size: 12px;
      line-height: 18px;
      font-weight: 800;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      color: var(--lq-brand-marker);
    }
    .brand-headline {
      margin: 0;
      font-size: 52px;
      line-height: 1.04;
      font-weight: 900;
      letter-spacing: -0.02em;
      color: var(--lq-brand-strong);
    }
    .brand-accent { color: var(--lq-brand-marker); }
    .brand-lead { margin: 0; max-width: 560px; font-size: 17px; line-height: 1.5; color: var(--lq-brand-lead); }

    .thread { --icon-size: 56px; max-width: 820px; padding-bottom: 16px; }
    .thread-steps { display: flex; position: relative; }
    .thread-step {
      flex: 1 1 0;
      min-width: 0;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 3px;
      text-align: center;
      position: relative;
      z-index: 1;
    }
    .thread-icon {
      width: var(--icon-size);
      height: var(--icon-size);
      margin-bottom: 6px;
      display: flex;
      align-items: center;
      justify-content: center;
      border-radius: 16px;
      background: var(--lq-brand-tile);
      border: 1px solid var(--lq-brand-line);
    }
    .thread-icon svg { width: 24px; height: 24px; }
    .thread-name {
      margin: 0;
      font-size: 14px;
      line-height: 20px;
      font-weight: 800;
      color: var(--lq-brand-strong);
    }
    .thread-caption { margin: 0; font-size: 12px; line-height: 16px; color: var(--lq-brand-quiet); }
    /* From the middle of the first icon to the middle of the last, half a step from each end. */
    .thread-rail {
      position: absolute;
      left: calc(50% / var(--step-count));
      right: calc(50% / var(--step-count));
      top: calc(var(--icon-size) / 2 - 1px);
      height: 2px;
      background: var(--lq-brand-line);
    }
    .thread-dot {
      position: absolute;
      top: -4px;
      left: 0;
      width: 10px;
      height: 10px;
      margin-left: -5px;
      border-radius: 9999px;
      background: var(--lq-brand-marker);
      box-shadow: 0 0 0 5px rgb(127 216 240 / 0.18);
    }
    .thread-loop {
      display: flex;
      justify-content: center;
      height: 28px;
      margin: 14px calc(50% / var(--step-count)) 0;
      border: 2px dashed rgb(127 216 240 / 0.5);
      border-top: 0;
      border-radius: 0 0 18px 18px;
    }
    .thread-loop-label {
      align-self: flex-end;
      display: flex;
      align-items: center;
      gap: 8px;
      margin-bottom: -14px;
      padding: 2px 12px;
      background: var(--lq-brand-bg);
      font-size: 13px;
      line-height: 20px;
      font-weight: 800;
      white-space: nowrap;
    }
    .thread-loop-label svg { width: 18px; height: 18px; color: var(--lq-brand-marker); }
    .brand-chips { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font-size: 12px; line-height: 18px; color: var(--lq-brand-quiet); }
    .brand-chip {
      padding: 3px 10px;
      border-radius: 9999px;
      border: 1px solid var(--lq-brand-chip-line);
      font-weight: 700;
      color: var(--lq-brand-text);
    }
    @container signin (max-width: 1279px) {
      .brand-panel { flex: 1 1 53%; padding: 32px 36px 28px; gap: 24px; }
      .brand-story { gap: 40px; }
      .brand-headline { font-size: 40px; }
      .brand-lead { font-size: 15px; }
      .thread { --icon-size: 48px; }
      .thread-icon { border-radius: 14px; }
      .thread-icon svg { width: 22px; height: 22px; }
      .thread-caption { display: none; }
    }
    @container signin (max-width: 899px) {
      .brand-panel {
        flex: none;
        width: 100%;
        padding: 24px 32px 30px;
        gap: 20px;
      }
      .brand-lead { display: none; }
      .brand-story { gap: 20px; }
      .brand-headline { font-size: 34px; }
    }
    /* Phone width: the brand panel is a short band with the mark, the product name and the tag line. */
    @container signin (max-width: 599px) {
      .brand-panel { padding: 16px 20px; }
      .brand-story, .brand-chips { display: none; }
    }
    @media (prefers-reduced-motion: no-preference) {
      .thread-dot { animation: thread-run 7s linear infinite; }
      @keyframes thread-run {
        from { left: 0%; }
        to { left: 100%; }
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .thread-dot { left: 38%; animation: none; }
    }
`;

function brandCopyHtml(brand: SignInBrand): string {
  const parts: string[] = [];
  if (brand.eyebrow !== undefined) {
    parts.push(`<p class="brand-eyebrow">${escape(brand.eyebrow)}</p>`);
  }
  if (brand.headline !== undefined) {
    const accent =
      brand.headlineAccent !== undefined
        ? ` <span class="brand-accent">${escape(brand.headlineAccent)}</span>`
        : '';
    parts.push(`<p class="brand-headline">${escape(brand.headline)}${accent}</p>`);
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
          <div class="thread-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${brandIcons[step.icon]}</svg></div>
          <p class="thread-name">${escape(step.name)}</p>
          <p class="thread-caption">${escape(step.caption)}</p>
        </div>`,
    )
    .join('');
  const loop =
    brand.loopLabel !== undefined
      ? `<div class="thread-loop"><span class="thread-loop-label">${loopIcon}${escape(brand.loopLabel)}</span></div>`
      : '';
  return `<div class="thread" style="--step-count: ${steps.length}" aria-hidden="true">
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
  const label = brand.chipsLabel !== undefined ? `<span>${escape(brand.chipsLabel)}</span>` : '';
  return `<div class="brand-chips">${label}${chips
    .map((chip) => `<span class="brand-chip">${escape(chip)}</span>`)
    .join('')}</div>`;
}

/** Left-hand brand panel: mark and product name, then what `IAM_SIGN_IN_BRAND` gives. */
export function renderBrandPanel(product: string, brand: SignInBrand | null | undefined): string {
  const settings = brand ?? {};
  const tagLine =
    settings.tagLine !== undefined ? `<p class="brand-tag">${escape(settings.tagLine)}</p>` : '';
  const story = `${brandCopyHtml(settings)}${brandThreadHtml(settings)}`;
  return `<aside class="brand-panel">
      <div class="brand-top">
        ${brandMark}
        <p class="brand-product">${escape(product)}</p>
        ${tagLine}
      </div>
      ${story === '' ? '' : `<div class="brand-story">${story}</div>`}
      ${brandChipsHtml(settings)}
    </aside>`;
}
