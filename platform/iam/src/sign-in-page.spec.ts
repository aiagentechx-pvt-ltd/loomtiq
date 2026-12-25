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
      'Signed out after a time without activity',
      'Signed out on this device',
      'Only one session can be active.',
      'Signing in',
      "Can't sign in? The support desk sets and resets passwords.",
    ]) {
      expect(html).toContain(words);
    }
    expect(html).toContain('role="alert"');
  });

  it('keeps the reason out of the signed query it sends back', () => {
    expect(html).toContain("params.get('reason')");
    expect(html).toContain("params.delete('reason')");
  });

  it('#1412 TC1 shows no notice, company, support address or extension that nobody entered', () => {
    expect(html).not.toContain('class="notices"');
    expect(html).not.toContain('<footer>');
    for (const sample of ['Demo Industries', 'support@example.com', '4100', '21/11/2026']) {
      expect(html).not.toContain(sample);
    }
  });

  it('#1412 TC2 shows the notices it is given, escaped, and keeps the embedded words valid JSON', () => {
    const page = renderSignInPage({
      product: 'loomtiq',
      notices: ['<b>Stock count</b> on Monday', 'a "quote" & more'],
    });
    expect(page).toContain('From the support desk');
    expect(page).not.toContain('<b>Stock count</b>');
    expect(page).toContain('&lt;b&gt;Stock count&lt;/b&gt; on Monday');
    expect(page).toContain('a &quot;quote&quot; &amp; more');
    const json = /<script type="application\/json" id="text">([\s\S]*?)<\/script>/.exec(page);
    expect(() => JSON.parse(json?.[1] ?? '')).not.toThrow();
  });

  it('#1412 TC4 names the environment in the footer when there is one', () => {
    const page = renderSignInPage({ product: 'loomtiq', environment: 'Staging <1>' });
    expect(page).toContain('<footer>');
    expect(page).toContain('Staging &lt;1&gt;');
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
      /@container signin \(max-width: 599px\) \{[^@]*\.brand-story, \.brand-chips \{ display: none; \}/,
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

  it('shows no headline, step or chip when brand configuration is absent', () => {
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

  it('#1412 TC6 adds nothing to the headline and the chips that is not configured', () => {
    const plain = renderSignInPage({
      product: 'loomtiq',
      brand: { headline: 'One thread', chips: ['North'] },
    });
    expect(plain).toContain('<p class="brand-headline">One thread</p>');
    expect(plain).toContain('<div class="brand-chips"><span class="brand-chip">North</span></div>');
  });

  it('#1412 TC6 draws the configured accent, chips text and document icon', () => {
    const full = renderSignInPage({
      product: 'loomtiq',
      brand: {
        headline: 'From dock to floor,',
        headlineAccent: 'one <thread>.',
        steps: [{ icon: 'document', name: 'Notice', caption: 'Sent ahead' }],
        chipsLabel: 'Built for plants in',
        chips: ['North'],
      },
    });
    expect(full).toContain(
      'From dock to floor, <span class="brand-accent">one &lt;thread&gt;.</span></p>',
    );
    expect(full).toContain('<span>Built for plants in</span><span class="brand-chip">North</span>');
    expect(full).toMatch(/<div class="thread-icon"><svg [^>]*><path /);
  });

  it('#1427 TC2 shows the focus on a field with an error, and keeps its error edge', () => {
    const focusedErrorField = /\.field\.bad:focus-within \.field-box \{([^}]*)\}/.exec(html)?.[1];
    expect(focusedErrorField).toContain('0 0 0 1px var(--lq-color-error)');
    expect(focusedErrorField).toContain('0 0 0 3px var(--lq-color-focus)');
    expect(focusedErrorField).toContain('var(--lq-color-focus-ring)');
  });

  it('#1580 TC1 outlines the box of the focused field in high-contrast mode', () => {
    const highContrastFocus =
      /@media \(forced-colors: active\) \{\s*\.field-box:has\(input:focus\) \{([^}]*)\}/.exec(
        html,
      )?.[1];
    expect(highContrastFocus).toContain('outline: 3px solid Highlight');
  });

  it('#1598 TC1 gives the submit button an edge in high-contrast mode', () => {
    const highContrastRules = /@media \(forced-colors: active\) \{([\s\S]*?)\n {4}\}/.exec(
      html,
    )?.[1];
    expect(highContrastRules).toContain('.submit { border: 1px solid ButtonText; }');
  });

  it('stops the thread dot when motion is reduced', () => {
    expect(html).toContain('prefers-reduced-motion: reduce');
    expect(html).toContain('.thread-dot { left: 38%; animation: none; }');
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
