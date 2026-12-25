import type { SignInBrand } from './env.js';
import { PASSWORD_POLICY } from './password-policy.js';
import { brandPanelCss, renderBrandPanel } from './sign-in-brand-panel.js';

/**
 * The page people reach from "Sign in" in any app this IAM serves. Plain HTML, CSS and a small
 * script because IAM does not import `@loomtiq/ui`. Layout follows the approved AUTH-01 design:
 * a brand panel on the left (see `sign-in-brand-panel.ts`) and the form on the right. Theme
 * colour tokens live with the brand panel so loomtiq's growth is not hidden behind this file's
 * seeded length baseline. Visible words live in `text` or in `IAM_SIGN_IN_BRAND` (passed as
 * `brand`). The product name comes from `IAM_DISPLAY_NAME` (passed as `product`).
 *
 * States: first visit, returning (remembered person, password only), wrong code or password, access
 * not active, timed out and signed in elsewhere (`?reason=timed-out|elsewhere`), signing in, and the
 * new password a temporary password must be swapped for before the sign-in completes.
 */
export type SignInPageOptions = {
  /** Product name on the brand line and page title. From `IAM_DISPLAY_NAME`. */
  product: string;
  /** Brand-panel copy from `IAM_SIGN_IN_BRAND`, or null / omitted for the mark and the product name only. */
  brand?: SignInBrand | null;
  /** The customer's current notices, plain text in the order to show them. None hides the board. */
  notices?: readonly string[];
  /** The footer label outside production, from `IAM_ENVIRONMENT_LABEL`. None hides the footer. */
  environment?: string | null;
  /** The customer's minimum password length (policy `password.minLength`). */
  minPasswordLength?: number;
  /** The person this browser remembers, or none. The server reads it from the cookie. */
  remembered?: { code: string; name: string } | null;
  /** Whether the customer's policy offers "Keep me logged in". A checkbox with id `keep-signed-in` is sent when present. */
  keepSignedInAllowed?: boolean;
};

const baseText = {
  productKind: 'MES',
  signIn: 'Sign in',
  signInIntro: 'Use your employee code and password.',
  welcome: 'Welcome back',
  welcomeIntro: 'Enter your password to carry on.',
  code: 'Employee code',
  password: 'Password',
  show: 'Show',
  hide: 'Hide',
  notYou: 'Not you?',
  keepSignedIn: 'Keep me signed in',
  keepSignedInHint: '— leave unticked on a shared computer',
  capsLock: 'Caps Lock is on',
  submit: 'Sign in',
  submitting: 'Signing in',
  support: "Can't sign in? The support desk sets and resets passwords.",
  noticesTitle: 'From the support desk',
  noticesLabel: 'Notices from the support desk',
  changeTitle: 'Set a new password',
  changeIntro: '',
  newPassword: 'New password',
  confirmPassword: 'Confirm new password',
  changeSubmit: 'Set password and continue',
  changeSubmitting: 'Saving',
  errors: {
    codeEmpty: 'Enter your employee code.',
    passwordEmpty: 'Enter your password.',
    wrongTitle: 'Employee code or password is incorrect',
    wrongBody: 'Check both and try again.',
    inactiveTitle: 'Your access is not active',
    inactiveBody: 'Contact the support desk to have it restored.',
    tooManyTitle: 'Too many attempts',
    tooManyBody: 'Wait a minute, then try again.',
    networkTitle: 'We could not reach the sign-in service',
    networkBody: 'Check your connection and try again.',
    otherTitle: 'Sign-in could not be completed',
    otherBody: 'Try again. If it keeps happening, contact the support desk.',
    newEmpty: 'Enter a new password.',
    mismatch: 'The two passwords are not the same.',
    changeFailed: 'The password could not be changed.',
    expiredTitle: 'The temporary password has been used',
    expiredBody: 'Contact the support desk for a new one.',
  },
  notices: {
    timedOutTitle: 'Signed out after a time without activity',
    timedOutBody: 'Unsaved work is kept as a draft where the screen supports it.',
    elsewhereTitle: 'Signed out on this device',
    elsewhereBody:
      'Your employee code was used to sign in somewhere else. Only one session can be active.',
  },
};

/** JSON for a script block: no character that could end the block or start a comment. */
const json = (value: unknown) =>
  JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');

const escape = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export { escape as escapeHtml };

const alertIcon = `<svg class="banner-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>`;
const infoIcon = `<svg class="banner-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>`;
const personIcon = `<svg class="field-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4.5 20.5c1.2-3.6 4-5.5 7.5-5.5s6.3 1.9 7.5 5.5"/></svg>`;
const lockIcon = `<svg class="field-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><rect x="4.5" y="10.5" width="15" height="10.5" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3M12 14.5v3"/></svg>`;
const spinner = `<svg class="spin" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-6.2-8.56"/></svg>`;

const formCss = `
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      background: var(--lq-page);
      color: var(--lq-page-text);
      font-family: var(--lq-font-family);
      font-size: 14px;
      line-height: 20px;
    }
    a { color: var(--lq-color-primary); }
    [hidden] { display: none !important; }

    .shell {
      container-type: inline-size;
      container-name: signin;
      display: flex;
      min-height: 100vh;
      width: 100%;
    }
    .form-panel {
      flex: 1 1 42%;
      display: flex;
      flex-direction: column;
      min-width: 0;
      background: var(--lq-color-surface);
      color: var(--lq-color-text-secondary);
    }
    .form-panel main {
      flex: 1;
      display: flex;
      flex-direction: column;
      justify-content: center;
      padding: 48px 56px 32px;
      max-width: 512px;
      width: 100%;
      margin: 0 auto;
    }
    h1 {
      margin: 0;
      font-size: 30px;
      line-height: 36px;
      font-weight: 900;
      letter-spacing: -0.01em;
      color: var(--lq-color-text-base);
    }
    .intro { margin: 6px 0 0; }
    form { display: flex; flex-direction: column; gap: 16px; margin: 24px 0 0; }

    .banner { display: flex; gap: 12px; padding: 16px; border-radius: 8px; color: var(--lq-color-text-base); border: 1px solid; }
    .banner.error { background: var(--lq-color-error-soft); border-color: var(--lq-color-error-border); }
    .banner.error .banner-icon { color: var(--lq-color-error); }
    .banner.info { background: var(--lq-color-info-soft); border-color: var(--lq-color-info-border); }
    .banner.info .banner-icon { color: var(--lq-color-primary); }
    .banner-icon { flex: none; margin-top: 1px; }
    .banner-text { display: flex; flex-direction: column; gap: 4px; }
    .banner-text strong { font-weight: 600; }

    .person { display: flex; align-items: center; gap: 12px; padding: 12px; border: 1px solid var(--lq-page-line); border-radius: 8px; }
    .avatar { flex: none; width: 36px; height: 36px; display: flex; align-items: center; justify-content: center; border-radius: 9999px; background: var(--lq-color-marker); color: var(--lq-brand-bg); font-size: 13px; font-weight: 600; }
    .who { flex: 1; min-width: 0; display: flex; flex-direction: column; }
    .who strong { font-weight: 600; color: var(--lq-color-text-base); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .who span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .linkish { border: 0; background: none; padding: 12px 4px; font: inherit; font-weight: 600; color: var(--lq-color-primary); cursor: pointer; }

    .field { display: flex; flex-direction: column; gap: 6px; }
    .field label { font-size: 13px; line-height: 20px; font-weight: 800; color: var(--lq-color-text-base); }
    .field-box {
      display: flex;
      align-items: center;
      gap: 10px;
      height: 48px;
      padding: 0 12px;
      background: var(--lq-color-surface);
      border: 1px solid var(--lq-color-control-border);
      border-radius: 10px;
    }
    .field:focus-within .field-box { border-color: var(--lq-color-focus); box-shadow: 0 0 0 1px var(--lq-color-focus), 0 0 0 4px var(--lq-color-focus-ring); }
    .field.bad .field-box { border-color: var(--lq-color-error); box-shadow: 0 0 0 1px var(--lq-color-error); }
    /* The error rule above replaces the focus shadow, so an error field with the focus draws both: the error edge, then the focus ring outside it. */
    .field.bad:focus-within .field-box { box-shadow: 0 0 0 1px var(--lq-color-error), 0 0 0 3px var(--lq-color-focus), 0 0 0 6px var(--lq-color-focus-ring); }
    .field-icon { flex: none; width: 18px; height: 18px; color: var(--lq-color-text-secondary); }
    .field input {
      flex: 1;
      min-width: 0;
      height: 44px;
      padding: 0;
      border: 0;
      outline: none;
      background: transparent;
      color: var(--lq-color-text-base);
      font: inherit;
      font-size: 16px;
      font-weight: 600;
    }
    #code { font-variant-numeric: tabular-nums; letter-spacing: 0.04em; }
    /* 48px to press: the margins reach over the box's border. */
    .toggle { flex: none; min-width: 48px; height: 48px; margin: -1px 0; padding: 0 4px; border: 0; background: none; font: inherit; font-size: 13px; font-weight: 800; color: var(--lq-color-primary); cursor: pointer; }
    .field-error { margin: -10px 0 0; font-size: 12px; line-height: 16px; color: var(--lq-color-error); }
    .field-error[id] { padding-left: 2px; }
    .field.off { opacity: 0.55; }
    .caps-hint {
      margin: -10px 0 0;
      font-size: 12px;
      line-height: 16px;
      color: var(--lq-color-warn);
    }

    .keep {
      display: flex;
      align-items: center;
      gap: 10px;
      min-height: 48px;
      margin: 0;
      font-size: 13px;
      font-weight: 600;
      color: var(--lq-color-text-base);
      cursor: pointer;
    }
    .keep-hint { color: var(--lq-color-text-secondary); }
    .keep input {
      flex: none;
      width: 18px;
      height: 18px;
      accent-color: var(--lq-color-check);
    }

    .submit {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 10px;
      width: 100%;
      height: 48px;
      border: 0;
      border-radius: 10px;
      background: var(--lq-color-submit);
      color: var(--lq-color-on-primary);
      font: inherit;
      font-size: 15px;
      font-weight: 800;
      cursor: pointer;
    }
    .submit:hover { background: var(--lq-color-submit-hover); }
    .submit[disabled] { opacity: 0.55; cursor: progress; }
    :is(a, button, input):focus-visible { outline: 3px solid var(--lq-color-focus); outline-offset: 2px; }
    .field input:focus-visible { outline: none; }
    /* High-contrast mode drops the shadows that mark the focused field, so its box gets an outline. :has(input:focus), not :focus-within: the "Show" button in the box draws its own. */
    @media (forced-colors: active) {
      .field-box:has(input:focus) { outline: 3px solid Highlight; outline-offset: 2px; }
      /* The mode drops the button's background too, which is all that shows its shape. */
      .submit { border: 1px solid ButtonText; }
    }
    .support { margin: 0; font-size: 12px; }

    .notices {
      padding: 0 56px 24px;
      max-width: 512px;
      width: 100%;
      margin: 0 auto;
    }
    .notices h2 { margin: 0 0 12px; font-size: 14px; line-height: 20px; font-weight: 800; color: var(--lq-color-text-base); }
    .notice {
      padding: 12px 14px;
      margin-bottom: 8px;
      border-radius: 8px;
      background: var(--lq-color-warn-soft);
      border: 1px solid var(--lq-color-warn-border);
      color: var(--lq-color-text-base);
      overflow-wrap: anywhere;
      white-space: pre-line;
    }
    .notice:last-child { margin-bottom: 0; }

    footer {
      display: flex;
      justify-content: center;
      padding: 16px 56px 24px;
      font-size: 12px;
      line-height: 16px;
    }
    footer .environment { display: inline-flex; align-items: center; gap: 8px; color: var(--lq-page-strong); }
    footer .dot { width: 8px; height: 8px; border-radius: 9999px; background: var(--lq-dot); }

    @container signin (max-width: 1279px) {
      .form-panel { flex: 1 1 47%; }
      .form-panel main, .notices, footer { padding-left: 40px; padding-right: 40px; }
    }
    /* A container query cannot style its own container, so the stacking is a viewport query. */
    @media (max-width: 899px) {
      .shell { flex-direction: column; }
    }
    @container signin (max-width: 899px) {
      .form-panel { flex: 1 1 auto; width: 100%; }
      .form-panel main { padding: 28px 20px 20px; justify-content: flex-start; }
      .form-panel main, .notices { max-width: 440px; }
      .notices, footer { padding-left: 20px; padding-right: 20px; }
    }

    @media (prefers-reduced-motion: no-preference) {
      .spin { animation: turn 0.9s linear infinite; }
      @keyframes turn { to { transform: rotate(360deg); } }
    }
`;

/** Shared with the refused page (`sign-in-refused-page.ts`), so a change here changes both. */
export const signInPageCss = `${brandPanelCss}${formCss}`;

const script = `
    const t = JSON.parse(document.querySelector('#text').textContent);
    const form = document.querySelector('#sign-in');
    const codeInput = document.querySelector('#code');
    const passwordInput = document.querySelector('#password');
    const codeField = document.querySelector('#code-field');
    const passwordField = document.querySelector('#password-field');
    const person = document.querySelector('#person');
    const banner = document.querySelector('#banner');
    const bannerTitle = document.querySelector('#banner-title');
    const bannerBody = document.querySelector('#banner-body');
    const heading = document.querySelector('#heading');
    const intro = document.querySelector('#intro');
    const submit = document.querySelector('#submit');
    const label = document.querySelector('#submit-label');
    const spinner = document.querySelector('#submit-spin');
    const toggle = document.querySelector('#toggle');
    const codeError = document.querySelector('#code-error');
    const passwordError = document.querySelector('#password-error');
    const capsHint = document.querySelector('#caps-hint');
    // The server puts the remembered person and the customer's policy here. Nothing is read from the browser's storage.
    let pageData = {};
    try { pageData = JSON.parse(document.querySelector('#page-data').textContent) || {}; } catch { pageData = {}; }
    let remembered = pageData.remembered && pageData.remembered.code && pageData.remembered.name ? pageData.remembered : null;
    let busy = false;

    const params = new URLSearchParams(window.location.search);
    const reason = params.get('reason');
    params.delete('reason');
    const oauthQuery = params.toString();

    function initials(name) {
      return name.split(/\\s+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join('');
    }
    function showBanner(kind, title, body) {
      banner.className = 'banner ' + kind;
      banner.querySelector('.banner-icon-error').hidden = kind !== 'error';
      banner.querySelector('.banner-icon-info').hidden = kind !== 'info';
      bannerTitle.textContent = title;
      bannerBody.textContent = body;
      banner.hidden = false;
    }
    function clearMarks() {
      banner.hidden = true;
      for (const n of [codeError, passwordError]) n.hidden = true;
      for (const f of [codeField, passwordField]) f.classList.remove('bad');
      codeInput.removeAttribute('aria-invalid');
      passwordInput.removeAttribute('aria-invalid');
    }
    function mark(input, field, node, message) {
      field.classList.add('bad');
      input.setAttribute('aria-invalid', 'true');
      if (message) { node.textContent = message; node.hidden = false; }
    }
    function setBusy(on) {
      busy = on;
      submit.disabled = on;
      spinner.hidden = !on;
      label.textContent = on ? t.submitting : t.submit;
      for (const el of [codeInput, passwordInput, toggle]) el.disabled = on;
      codeField.classList.toggle('off', on);
      passwordField.classList.toggle('off', on);
      if (on) submit.setAttribute('aria-busy', 'true'); else submit.removeAttribute('aria-busy');
    }
    function showReturning() {
      person.hidden = false;
      codeField.hidden = true;
      document.querySelector('#person-avatar').textContent = initials(remembered.name);
      document.querySelector('#person-name').textContent = remembered.name;
      document.querySelector('#person-code').textContent = t.code + ' ' + remembered.code;
      codeInput.value = remembered.code;
      heading.textContent = t.welcome;
      intro.textContent = t.welcomeIntro;
    }
    function showFirst() {
      person.hidden = true;
      codeField.hidden = false;
      heading.textContent = t.signIn;
      intro.textContent = t.signInIntro;
    }
    function reasonBanner() {
      if (reason === 'timed-out') showBanner('info', t.notices.timedOutTitle, t.notices.timedOutBody);
      else if (reason === 'elsewhere') showBanner('info', t.notices.elsewhereTitle, t.notices.elsewhereBody);
    }
    function syncCaps(event) {
      if (!capsHint) return;
      const on = Boolean(event.getModifierState && event.getModifierState('CapsLock'));
      capsHint.hidden = !on;
    }

    toggle.addEventListener('click', () => {
      const showing = passwordInput.type === 'text';
      passwordInput.type = showing ? 'password' : 'text';
      toggle.textContent = showing ? t.show : t.hide;
      toggle.setAttribute('aria-pressed', String(!showing));
    });
    passwordInput.addEventListener('keydown', syncCaps);
    passwordInput.addEventListener('keyup', syncCaps);
    document.querySelector('#not-you').addEventListener('click', () => {
      // The cookie is HttpOnly, so the server clears it. If that fails the next visit shows the person again.
      fetch('/api/public/sign-in/forget-employee', { method: 'POST', credentials: 'same-origin' }).catch(() => undefined);
      remembered = null;
      codeInput.value = '';
      passwordInput.value = '';
      clearMarks();
      showFirst();
      codeInput.focus();
    });

    if (remembered) { showReturning(); passwordInput.focus(); } else { showFirst(); codeInput.focus(); }
    reasonBanner();

    function keepSignedIn() {
      const box = document.querySelector('#keep-signed-in');
      return Boolean(pageData.keepSignedInAllowed && box && box.checked);
    }

    async function post(path, payload) {
      const response = await fetch(path, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ ...payload, keepSignedIn: keepSignedIn(), oauth_query: oauthQuery }),
      });
      const body = await response.json().catch(() => null);
      return { response, body };
    }

    const changeForm = document.querySelector('#change-password');
    const newInput = document.querySelector('#new-password');
    const confirmInput = document.querySelector('#confirm-password');
    const newField = document.querySelector('#new-field');
    const confirmField = document.querySelector('#confirm-field');
    const newError = document.querySelector('#new-error');
    const confirmError = document.querySelector('#confirm-error');
    const changeSubmit = document.querySelector('#change-submit');
    const changeLabel = document.querySelector('#change-label');
    let changeTicket = '';

    function showChange(ticket) {
      changeTicket = ticket;
      form.hidden = true;
      changeForm.hidden = false;
      heading.textContent = t.changeTitle;
      intro.textContent = t.changeIntro;
      newInput.focus();
    }
    function backToSignIn(title, bodyText) {
      changeTicket = '';
      newInput.value = '';
      confirmInput.value = '';
      changeForm.hidden = true;
      form.hidden = false;
      passwordInput.value = '';
      if (remembered) showReturning(); else showFirst();
      showBanner('error', title, bodyText);
      passwordInput.focus();
    }
    function clearChangeMarks() {
      for (const n of [newError, confirmError]) n.hidden = true;
      for (const f of [newField, confirmField]) f.classList.remove('bad');
      newInput.removeAttribute('aria-invalid');
      confirmInput.removeAttribute('aria-invalid');
    }
    function setChangeBusy(on) {
      busy = on;
      changeSubmit.disabled = on;
      changeLabel.textContent = on ? t.changeSubmitting : t.changeSubmit;
      for (const el of [newInput, confirmInput]) el.disabled = on;
      if (on) changeSubmit.setAttribute('aria-busy', 'true'); else changeSubmit.removeAttribute('aria-busy');
    }

    changeForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (busy) return;
      clearChangeMarks();
      if (!newInput.value) { mark(newInput, newField, newError, t.errors.newEmpty); newInput.focus(); return; }
      if (newInput.value !== confirmInput.value) {
        mark(confirmInput, confirmField, confirmError, t.errors.mismatch);
        confirmInput.select();
        return;
      }
      setChangeBusy(true);
      try {
        const { response, body } = await post('/api/auth/sign-in/change-password', {
          changeTicket,
          newPassword: newInput.value,
        });
        if (response.ok) {
          if (body && body.url) { window.location.assign(body.url); return; }
          setChangeBusy(false);
          return;
        }
        setChangeBusy(false);
        // The temporary password is used up, so a refused or timed-out change cannot be retried here.
        if (response.status === 401 || (body && body.error === 'invalid_signature')) {
          backToSignIn(t.errors.expiredTitle, t.errors.expiredBody);
          return;
        }
        mark(newInput, newField, newError, body && body.message ? body.message : t.errors.changeFailed);
        newInput.select();
      } catch {
        setChangeBusy(false);
        mark(newInput, newField, newError, t.errors.networkTitle);
      }
    });

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (busy) return;
      clearMarks();
      const code = codeInput.value.trim();
      if (!code) { mark(codeInput, codeField, codeError, t.errors.codeEmpty); codeInput.focus(); return; }
      if (!passwordInput.value) { mark(passwordInput, passwordField, passwordError, t.errors.passwordEmpty); passwordInput.focus(); return; }
      setBusy(true);
      try {
        const { response, body } = await post('/api/auth/sign-in/employee-code', {
          employeeCode: code,
          password: passwordInput.value,
        });
        if (response.ok && body && body.mustChangePassword && body.changeTicket) {
          setBusy(false);
          showChange(body.changeTicket);
          return;
        }
        if (response.ok) {
          if (body && body.url) { window.location.assign(body.url); return; }
          setBusy(false);
          return;
        }
        setBusy(false);
        if (response.status === 401) {
          showBanner('error', t.errors.wrongTitle, t.errors.wrongBody);
          mark(codeInput, codeField, codeError, '');
          mark(passwordInput, passwordField, passwordError, '');
          passwordInput.select();
        } else if (response.status === 403) {
          showBanner('error', t.errors.inactiveTitle, t.errors.inactiveBody);
        } else if (response.status === 429) {
          showBanner('error', t.errors.tooManyTitle, t.errors.tooManyBody);
        } else {
          showBanner('error', t.errors.otherTitle, t.errors.otherBody);
        }
      } catch {
        setBusy(false);
        showBanner('error', t.errors.networkTitle, t.errors.networkBody);
      }
    });
`;

export function renderSignInPage(options: SignInPageOptions): string {
  const minLength = options.minPasswordLength ?? PASSWORD_POLICY.minLength;
  const text = {
    ...baseText,
    product: options.product,
    changeIntro: `It must be at least ${minLength} characters and different from the temporary password.`,
  };
  const pageData = {
    remembered: options.remembered ?? null,
    keepSignedInAllowed: options.keepSignedInAllowed === true,
    minPasswordLength: minLength,
  };
  const notices = options.notices ?? [];
  const noticeBoard =
    notices.length === 0
      ? ''
      : `<aside class="notices" aria-label="${escape(text.noticesLabel)}">
        <h2>${escape(text.noticesTitle)}</h2>
        ${notices.map((notice) => `<div class="notice">${escape(notice)}</div>`).join('\n        ')}
      </aside>`;
  const environment = options.environment ?? null;
  const footer =
    environment === null
      ? ''
      : `<footer><span class="environment"><span class="dot"></span>${escape(environment)}</span></footer>`;
  const keepRow =
    options.keepSignedInAllowed === true
      ? `<label class="keep"><input type="checkbox" id="keep-signed-in" name="keepSignedIn" /><span>${escape(text.keepSignedIn)}<span class="keep-hint"> ${escape(text.keepSignedInHint)}</span></span></label>`
      : '';
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="color-scheme" content="light dark" />
  <title>${escape(text.signIn)} · ${escape(text.product)}</title>
  <style>${signInPageCss}  </style>
</head>
<body>
  <div class="shell">
    ${renderBrandPanel(options.product, options.brand)}
    <div class="form-panel">
      <main>
        <h1 id="heading">${escape(text.signIn)}</h1>
        <p class="intro" id="intro">${escape(text.signInIntro)}</p>
        <form id="sign-in" novalidate>
          <div id="banner" class="banner error" role="alert" hidden>
            <span class="banner-icon-error">${alertIcon}</span><span class="banner-icon-info" hidden>${infoIcon}</span>
            <div class="banner-text"><strong id="banner-title"></strong><span id="banner-body"></span></div>
          </div>
          <div id="person" class="person" hidden>
            <div id="person-avatar" class="avatar" aria-hidden="true"></div>
            <div class="who"><strong id="person-name"></strong><span id="person-code"></span></div>
            <button type="button" id="not-you" class="linkish">${escape(text.notYou)}</button>
          </div>
          <div id="code-field" class="field">
            <label for="code">${escape(text.code)}</label>
            <div class="field-box">
              ${personIcon}
              <input id="code" name="code" type="text" inputmode="text" autocomplete="username" autocapitalize="none" spellcheck="false" aria-describedby="code-error" />
            </div>
          </div>
          <p id="code-error" class="field-error" hidden></p>
          <div id="password-field" class="field">
            <label for="password">${escape(text.password)}</label>
            <div class="field-box">
              ${lockIcon}
              <input id="password" name="password" type="password" autocomplete="current-password" aria-describedby="password-error caps-hint" />
              <button type="button" id="toggle" class="toggle" aria-pressed="false" aria-controls="password">${escape(text.show)}</button>
            </div>
          </div>
          <p id="password-error" class="field-error" hidden></p>
          <p id="caps-hint" class="caps-hint" hidden>${escape(text.capsLock)}</p>
          ${keepRow}
          <button type="submit" id="submit" class="submit"><span id="submit-spin" hidden>${spinner}</span><span id="submit-label">${escape(text.submit)}</span></button>
          <p class="support">${escape(text.support)}</p>
        </form>
        <form id="change-password" novalidate hidden>
          <div id="new-field" class="field">
            <label for="new-password">${escape(text.newPassword)}</label>
            <div class="field-box">
              ${lockIcon}
              <input id="new-password" name="newPassword" type="password" autocomplete="new-password" aria-describedby="new-error" />
            </div>
          </div>
          <p id="new-error" class="field-error" role="alert" hidden></p>
          <div id="confirm-field" class="field">
            <label for="confirm-password">${escape(text.confirmPassword)}</label>
            <div class="field-box">
              ${lockIcon}
              <input id="confirm-password" name="confirmPassword" type="password" autocomplete="new-password" aria-describedby="confirm-error" />
            </div>
          </div>
          <p id="confirm-error" class="field-error" role="alert" hidden></p>
          <button type="submit" id="change-submit" class="submit"><span id="change-label">${escape(text.changeSubmit)}</span></button>
          <p class="support">${escape(text.support)}</p>
        </form>
      </main>
      ${noticeBoard}
      ${footer}
    </div>
  </div>
  <script type="application/json" id="page-data">${json(pageData)}</script>
  <script type="application/json" id="text">${json(text)}</script>
  <script>${script}  </script>
</body>
</html>
`;
}
