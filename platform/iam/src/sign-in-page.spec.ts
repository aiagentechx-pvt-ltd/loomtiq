import { renderSignInPage } from './sign-in-page.js';

describe('sign-in page', () => {
  const html = renderSignInPage({ product: 'loomtiq' });

  it('uses the lq tokens, light and dark, and the signed oauth query', () => {
    expect(html).toContain('--lq-color-primary: #1B6688');
    expect(html).toContain('--lq-color-text-base: #1F2A33');
    expect(html).toContain('--lq-page: #F3F5F7');
    expect(html).toContain('--lq-color-error: #A3262A');
    expect(html).toContain('prefers-color-scheme: dark');
    expect(html).toContain('--lq-page: #0F1C22');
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
    expect(html).toContain('Contact the support desk for a new one.');
    expect(html).toContain('autocomplete="new-password"');
    expect(html).not.toContain('Sign in again');
  });

  it('#541 TC1 never calls the product an ERP', () => {
    const page = renderSignInPage({ product: 'loomtiq' });
    const visibleText = page.replace(/<(script|style)[\s\S]*?<\/\1>/g, '').replace(/<[^>]+>/g, ' ');
    expect(visibleText).not.toMatch(/\bERP\b/);
  });

  it('stays free of the product ui', () => {
    expect(html.toLowerCase()).not.toContain('antd');
    expect(html).not.toContain('@loomtiq/ui');
  });

  it('asks for the employee code and password on one card, with labelled fields', () => {
    expect(html).toContain('<h1 id="heading">Sign in</h1>');
    expect(html).toContain('Use your employee code and password.');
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
      'Contact the support desk to have it restored.',
      'Signed out after 5 minutes without activity',
      'Signed out on this device',
      'Only one session can be active.',
      'Signing in',
      "Can't sign in? The support desk sets and resets passwords: extension 4100.",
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
    expect(html).toContain('From the support desk');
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
    expect(page).toContain('id="keep-signed-in"');
    expect(page).toContain('Keep me signed in');
    expect(page).not.toContain('</script>Ada');
    expect(page).not.toContain('localStorage');
    expect(page).toContain('/api/public/sign-in/forget-employee');
    expect(renderSignInPage({ product: 'loomtiq' })).toContain('"remembered":null');
  });

  it('lays out the brand panel then the form with the 58/42 split and container breakpoints', () => {
    expect(html).toContain('class="shell"');
    expect(html).toContain('class="brand-panel"');
    expect(html).toContain('class="form-panel"');
    expect(html.indexOf('brand-panel')).toBeLessThan(html.indexOf('form-panel'));
    expect(html).toContain('flex: 1 1 58%');
    expect(html).toContain('flex: 1 1 42%');
    expect(html).toContain('max-width: 1279px');
    expect(html).toContain('max-width: 899px');
    expect(html).toContain('container-type: inline-size');
  });

  it('#987 TC1 stacks the panels from a viewport rule and shrinks the brand panel to a band at phone width', () => {
    // A container query cannot style its own container, so the shell's direction needs a media query.
    expect(html).toMatch(/@media \(max-width: 899px\) \{\s*\.shell \{ flex-direction: column; \}/);
    expect(html).not.toMatch(/@container signin \(max-width: 899px\) \{\s*\.shell/);
    expect(html).toMatch(
      /@container signin \(max-width: 599px\) \{[^@]*\.brand-copy, \.thread, \.brand-chips \{ display: none; \}/,
    );
    expect(html).toContain('.form-panel { flex: 1 1 auto; width: 100%; }');
    expect(html).toContain('padding: 28px 20px 20px');
  });

  it('#987 TC2 keeps the desktop split and padding rules', () => {
    expect(html).toContain('.form-panel main {\n      flex: 1;');
    expect(html).toContain('padding: 48px 56px 32px');
    expect(html).toContain('flex: 1 1 58%');
    expect(html).toContain('flex: 1 1 42%');
    expect(html).toContain('.shell {\n      container-type: inline-size;');
  });

  it('shows the product name only when brand configuration is absent', () => {
    expect(html).toContain('class="brand-product">loomtiq</');
    expect(html).not.toContain('class="brand-headline"');
    expect(html).not.toContain('class="thread-step"');
    expect(html).not.toContain('class="brand-chip"');
  });

  it('takes every headline, step and chip from brand configuration', () => {
    const brand = {
      tagLine: 'Sample plant operations',
      eyebrow: 'Gate · Store · Issue',
      headline: 'One thread from dock to floor.',
      lead: 'Trace every carton across your plants.',
      steps: [
        { icon: 'truck' as const, name: 'Arrive', caption: 'At the dock' },
        { icon: 'gate' as const, name: 'Enter', caption: 'Through the gate' },
        { icon: 'box' as const, name: 'Receive', caption: 'Into stock' },
      ],
      loopLabel: 'Two-way sync',
      chips: ['Plant North', 'Plant South'],
    };
    const page = renderSignInPage({ product: 'loomtiq', brand });
    expect(page).toContain(brand.tagLine);
    expect(page).toContain(brand.eyebrow);
    expect(page).toContain(brand.headline);
    expect(page).toContain(brand.lead);
    expect(page).toContain(brand.loopLabel);
    for (const step of brand.steps) {
      expect(page).toContain(step.name);
      expect(page).toContain(step.caption);
    }
    for (const chip of brand.chips) {
      expect(page).toContain(chip);
    }
  });

  it('stops the thread dot when motion is reduced', () => {
    expect(html).toContain('prefers-reduced-motion: reduce');
    expect(html).toContain('.thread-dot { left: 40%; animation: none; }');
    expect(html).toContain('animation: thread-run 7s linear infinite');
  });

  it('puts visible form words only through text or brand configuration', () => {
    const brand = {
      headline: 'Configured headline only',
      steps: [{ icon: 'check' as const, name: 'Step A', caption: 'Caption A' }],
      chips: ['Chip A'],
    };
    const page = renderSignInPage({
      product: 'Acme',
      brand,
      notices: [],
      footer: [],
      keepSignedInAllowed: true,
    });
    const textJson = /<script type="application\/json" id="text">([\s\S]*?)<\/script>/.exec(page);
    const text = JSON.parse(textJson?.[1] ?? '{}') as Record<string, unknown>;
    expect(page).toContain(`>${text.signIn as string}<`);
    expect(page).toContain(`>${text.code as string}<`);
    expect(page).toContain(`>${text.password as string}<`);
    expect(page).toContain(`>${text.keepSignedIn as string}<`);
    expect(page).toContain(`>${text.capsLock as string}<`);
    expect(page).toContain(brand.headline);
    expect(page).toContain('Step A');
    expect(page).toContain('Chip A');
    // No SSO / forgot / language / badge / workspace copy on the page.
    expect(page.toLowerCase()).not.toContain('continue with company sso');
    expect(page.toLowerCase()).not.toContain('forgot password');
    expect(page.toLowerCase()).not.toContain('shared floor device');
  });
});
