import { renderSignInPage } from './sign-in-page.js';

describe('sign-in page', () => {
  const html = renderSignInPage({ product: 'loomtiq' });

  it('uses the lq tokens, light and dark, and the signed oauth query', () => {
    expect(html).toContain('prefers-color-scheme: dark');
    expect(html).toContain('oauth_query');
  });

  it('asks for the employee code, not an email, and has the new-password step', () => {
    expect(html).toContain('Employee code');
    expect(html).toContain('/api/auth/sign-in/employee-code');
    expect(html).not.toContain('/api/auth/sign-in/email');
    expect(html).not.toContain('type="email"');
    expect(html).toContain('/api/auth/sign-in/change-password');
    expect(html).toContain('Set a new password');
    expect(html).toContain('The temporary password has been used');
    expect(html).toContain('Contact the ERP support desk for a new one.');
    expect(html).toContain('autocomplete="new-password"');
    expect(html).not.toContain('Sign in again');
  });

  it('stays free of the product ui', () => {
    expect(html.toLowerCase()).not.toContain('antd');
    expect(html).not.toContain('@loomtiq/ui');
  });

  it('asks for the employee code and password on one card, with labelled fields', () => {
    expect(html).toContain('<h1 id="heading">Sign in</h1>');
    expect(html).toContain('Use your employee code and ERP password.');
    expect(html).toContain('<label for="code">Employee code</label>');
    expect(html).toContain('<label for="password">Password</label>');
    expect(html).toContain('autocomplete="username"');
    expect(html).toContain('autocomplete="current-password"');
    expect(html).toContain('aria-pressed="false"');
  });

  it('has the words for each state of the design', () => {
    for (const words of [
      'Welcome back',
      'Enter your password to carry on.',
      'Not you?',
      'Employee code or password is incorrect',
      'Check both and try again.',
      'Your access is not active',
      'Contact the ERP support desk to have it restored.',
      'Signed out after 5 minutes without activity',
      'Signed out on this device',
      'Only one session can be active.',
      'Signing in',
      "Can't sign in? The ERP support desk sets and resets passwords: extension 4100.",
    ]) {
      expect(html).toContain(words);
    }
    expect(html).toContain('role="alert"');
  });

  it('keeps the reason out of the signed query it sends back', () => {
    expect(html).toContain("params.get('reason')");
    expect(html).toContain("params.delete('reason')");
  });

  it('shows the notice board and footer, and hides the board when there are no notices', () => {
    expect(html).toContain('From the ERP support desk');
    expect(html).toContain('Demo Industries Pvt Ltd');
    expect(html).toContain('loomtiq');
    const bare = renderSignInPage({ product: 'loomtiq', notices: [], footer: [] });
    expect(bare).not.toContain('class="notices"');
    expect(bare).not.toContain('Demo Industries Pvt Ltd');
  });

  it('escapes notice text and keeps the embedded words valid JSON', () => {
    const page = renderSignInPage({
      product: 'loomtiq',
      notices: [{ when: '<b>x</b>', what: 'a "quote" & more' }],
    });
    expect(page).not.toContain('<b>x</b>');
    expect(page).toContain('&lt;b&gt;x&lt;/b&gt;');
    const json = /<script type="application\/json" id="text">([\s\S]*?)<\/script>/.exec(page);
    expect(() => JSON.parse(json?.[1] ?? '')).not.toThrow();
  });

  it('takes the minimum length and the remembered person from the server, and reads no storage', () => {
    const page = renderSignInPage({
      product: 'loomtiq',
      minPasswordLength: 12,
      remembered: { code: 'E-1', name: '</script>Ada' },
      keepSignedInAllowed: true,
    });
    expect(page).toContain('at least 12 characters');
    expect(page).not.toContain('at least 8 characters');
    expect(page).toContain('"keepSignedInAllowed":true');
    expect(page).not.toContain('</script>Ada');
    expect(page).not.toContain('localStorage');
    expect(page).toContain('/api/public/sign-in/forget-employee');
    expect(renderSignInPage({ product: 'loomtiq' })).toContain('"remembered":null');
  });
});
