import { PASSWORD_POLICY } from './password-policy.js';

/**
 *
 * States: first visit, returning (remembered person, password only), wrong code or password, access
 * not active, timed out and signed in elsewhere (`?reason=timed-out|elsewhere`), signing in, and the
 * new password a temporary password must be swapped for before the sign-in completes.
 */
export type Notice = { when: string; what: string };

export type SignInPageOptions = {
  /** Product name on the brand line and page title. From `IAM_DISPLAY_NAME`. */
  product: string;
  /** Notices from the support desk, newest first. None hides the board. */
  notices?: readonly Notice[];
  /** Footer items, left to right. */
  footer?: readonly string[];
  /** The customer's minimum password length (policy `password.minLength`). */
  minPasswordLength?: number;
  /** The person this browser remembers, or none. The server reads it from the cookie. */
  remembered?: { code: string; name: string } | null;
  /** Whether the customer's policy offers "Keep me logged in". A checkbox with id `keep-signed-in` is sent when present. */
  keepSignedInAllowed?: boolean;
};

/** The canvas's sample content. Replace with real notices and footer items when IAM has a source. */
const sample: Required<Pick<SignInPageOptions, 'notices' | 'footer'>> = {
  notices: [
    {
      when: 'Saturday 21/11/2026, 22:00 to 23:30',
      what: 'The service will be unavailable for planned maintenance. Save and sign out before 22:00.',
    },
    {
      when: 'Monday 30/11/2026',
      what: 'October books close. Post pending vouchers before the end of the day.',
    },
  ],
  footer: ['Demo Industries Pvt Ltd', 'erp.support@example.com'],
};

const baseText = {
  productKind: 'ERP',
  signIn: 'Sign in',
  signInIntro: 'Use your employee code and ERP password.',
  welcome: 'Welcome back',
  welcomeIntro: 'Enter your password to carry on.',
  code: 'Employee code',
  password: 'Password',
  show: 'Show',
  hide: 'Hide',
  notYou: 'Not you?',
  submit: 'Sign in',
  submitting: 'Signing in',
  enter: 'Enter',
  support: "Can't sign in? The ERP support desk sets and resets passwords: extension 4100.",
  noticesTitle: 'From the ERP support desk',
  noticesLabel: 'Notices from the ERP support desk',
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
    inactiveBody: 'Contact the ERP support desk to have it restored.',
    tooManyTitle: 'Too many attempts',
    tooManyBody: 'Wait a minute, then try again.',
    networkTitle: 'We could not reach the sign-in service',
    networkBody: 'Check your connection and try again.',
    otherTitle: 'Sign-in could not be completed',
    otherBody: 'Try again. If it keeps happening, contact the ERP support desk.',
    newEmpty: 'Enter a new password.',
    mismatch: 'The two passwords are not the same.',
    changeFailed: 'The password could not be changed.',
    expiredTitle: 'The temporary password has been used',
    expiredBody: 'Contact the ERP support desk for a new one.',
  },
  notices: {
    timedOutTitle: 'Signed out after 5 minutes without activity',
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

const alertIcon = `<svg class="banner-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>`;
const infoIcon = `<svg class="banner-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>`;
const spinner = `<svg class="spin" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-6.2-8.56"/></svg>`;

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
      min-width: 0;
      background: var(--lq-color-surface);
      color: var(--lq-color-text-secondary);
    }

    .banner { display: flex; gap: 12px; padding: 16px; border-radius: 8px; color: var(--lq-color-text-base); border: 1px solid; }
    .banner.error { background: var(--lq-color-error-soft); border-color: var(--lq-color-error-border); }
    .banner.error .banner-icon { color: var(--lq-color-error); }
    .banner.info { background: var(--lq-color-info-soft); border-color: var(--lq-color-info-border); }
    .banner.info .banner-icon { color: var(--lq-color-primary); }
    .banner-icon { flex: none; margin-top: 1px; }
    .banner-text { display: flex; flex-direction: column; gap: 4px; }
    .banner-text strong { font-weight: 600; }

    .avatar { flex: none; width: 36px; height: 36px; display: flex; align-items: center; justify-content: center; border-radius: 9999px; background: var(--lq-color-marker); color: var(--lq-color-text-base); font-size: 13px; font-weight: 600; }
    .who { flex: 1; min-width: 0; display: flex; flex-direction: column; }
    .who strong { font-weight: 600; color: var(--lq-color-text-base); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .who span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .linkish { border: 0; background: none; padding: 12px 4px; font: inherit; font-weight: 600; color: var(--lq-color-primary); cursor: pointer; }

    .field {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 0 12px 0 16px;
      border: 1px solid var(--lq-color-control-border);
      border-radius: 8px;
    }
    .field.plain { padding-right: 16px; }
    .field:focus-within { border-color: var(--lq-color-primary); box-shadow: 0 0 0 1px var(--lq-color-primary); }
    .field.bad { border-color: var(--lq-color-error); box-shadow: 0 0 0 1px var(--lq-color-error); }
    .field-body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
    .field label { font-size: 12px; line-height: 16px; font-weight: 600; color: var(--lq-color-text-secondary); }
    .field:focus-within label { color: var(--lq-color-primary); }
    .field.bad label { color: var(--lq-color-error); }
    .field input {
      width: 100%;
      height: 24px;
      padding: 0;
      border: 0;
      outline: none;
      background: transparent;
      color: var(--lq-color-text-base);
      font: inherit;
      font-size: 16px;
      line-height: 24px;
    }
    #code { font-variant-numeric: tabular-nums; letter-spacing: 0.04em; }
    .field-error { margin: -6px 0 0; font-size: 12px; line-height: 16px; color: var(--lq-color-error); }
    .field-error[id] { padding-left: 2px; }
    .field.off { opacity: 0.55; }

    .submit {
      position: relative;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 10px;
      width: 100%;
      margin-top: 4px;
      border: 0;
      border-radius: 8px;
      background: var(--lq-color-primary);
      color: var(--lq-color-on-primary);
      font: inherit;
      font-size: 16px;
      line-height: 24px;
      font-weight: 600;
      letter-spacing: 0.005em;
      cursor: pointer;
    }
    .submit:hover { background: var(--lq-color-primary-hover); }
    .submit[disabled] { opacity: 0.55; cursor: progress; }
    .submit kbd {
      position: absolute;
      right: 16px;
      top: 50%;
      transform: translateY(-50%);
      padding: 2px 8px;
      border: 1px solid rgb(255 255 255 / 0.45);
      border-radius: 4px;
      font: inherit;
      font-size: 12px;
      line-height: 16px;
      font-weight: 600;
    }
    :is(a, button, input):focus-visible { outline: 2px solid var(--lq-color-primary); outline-offset: 2px; }
    .field input:focus-visible { outline: none; }
    .support { margin: 8px 0 0; }


    footer .env { display: inline-flex; align-items: center; gap: 8px; color: var(--lq-page-strong); }
    footer .dot { width: 8px; height: 8px; border-radius: 9999px; background: var(--lq-dot); }
      .submit kbd { display: none; }
    }
    @media (prefers-reduced-motion: no-preference) {
      .spin { animation: turn 0.9s linear infinite; }
      @keyframes turn { to { transform: rotate(360deg); } }
    }
`;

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
      submit.querySelector('kbd').hidden = on;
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

    toggle.addEventListener('click', () => {
      const showing = passwordInput.type === 'text';
      passwordInput.type = showing ? 'password' : 'text';
      toggle.textContent = showing ? t.show : t.hide;
      toggle.setAttribute('aria-pressed', String(!showing));
    });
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
  const notices = options.notices ?? sample.notices;
  const footer = options.footer ?? sample.footer;
  const noticeBoard =
    notices.length === 0
      ? ''
      : `<aside class="notices" aria-label="${escape(text.noticesLabel)}">
        <h2>${escape(text.noticesTitle)}</h2>
        ${notices.map((n) => `<div class="notice"><div class="when">${escape(n.when)}</div><div>${escape(n.what)}</div></div>`).join('\n        ')}
      </aside>`;
  const footerItems = footer.map((item) => `<span>${escape(item)}</span>`).join('');
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="color-scheme" content="light dark" />
  <style>${css}  </style>
</head>
<body>
          </div>
          </div>
          </div>
          </div>
  </div>
  <script type="application/json" id="page-data">${json(pageData)}</script>
  <script type="application/json" id="text">${json(text)}</script>
  <script>${script}  </script>
</body>
</html>
`;
}
