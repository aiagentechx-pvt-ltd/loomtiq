// @vitest-environment jsdom
import { renderSignInPage, type SignInPageOptions } from './sign-in-page.js';

type SignInAnswer = { status: number; body: unknown };

/** Opens the page in a frame of its own, with its script running and the server's answer to a sign-in. */
function openPage(options: Partial<SignInPageOptions>, answer: SignInAnswer, query = ''): Document {
  const frame = document.createElement('iframe');
  // The page is written into a blank frame, so its script reads `?reason=` from the frame's own address.
  frame.src = `about:blank${query}`;
  document.body.replaceChildren(frame);
  const page = frame.contentDocument;
  if (page === null || page.defaultView === null) {
    throw new Error('The frame for the sign-in page has no document');
  }
  page.defaultView.fetch = async () =>
    new Response(JSON.stringify(answer.body), { status: answer.status });
  page.open();
  page.write(renderSignInPage({ product: 'loomtiq', ...options }));
  page.close();
  return page;
}

function find<T extends HTMLElement = HTMLElement>(page: Document, selector: string): T {
  const found = page.querySelector<T>(selector);
  if (found === null) {
    throw new Error(`The sign-in page has no ${selector}`);
  }
  return found;
}

function signIn(page: Document): void {
  find<HTMLInputElement>(page, '#code').value = 'E-1';
  find<HTMLInputElement>(page, '#password').value = 'a password';
  find(page, '#submit').click();
}

describe('sign-in page in the browser', () => {
  const accepted: SignInAnswer = { status: 200, body: {} };

  it('#1412 TC8 names each field by the label above its box, and has no key tag', () => {
    const page = openPage({}, accepted);
    const names = ['#code', '#password', '#new-password', '#confirm-password'].map(
      (selector) => find<HTMLInputElement>(page, selector).labels?.[0]?.textContent,
    );
    expect(names).toEqual(['Employee code', 'Password', 'New password', 'Confirm new password']);
    expect(page.querySelector('.field-box label')).toBeNull();
    expect(page.querySelector('kbd')).toBeNull();
  });

  it('#1412 TC10 hides the whole employee code field for a returning person until "Not you?"', () => {
    const page = openPage({ remembered: { code: 'E-1', name: 'Ada Lovelace' } }, accepted);
    const codeField = find(page, '#code-field');
    expect(codeField.hidden).toBe(true);
    expect(codeField.textContent).toContain('Employee code');
    find(page, '#not-you').click();
    expect(codeField.hidden).toBe(false);
  });

  it('#1412 TC10 marks both fields after a wrong password and lets the person try again', async () => {
    const page = openPage({}, { status: 401, body: {} });
    signIn(page);
    expect(find(page, '#submit').getAttribute('aria-busy')).toBe('true');
    await vi.waitFor(() => expect(find(page, '#banner').hidden).toBe(false));
    expect(find(page, '#code-field').classList.contains('bad')).toBe(true);
    expect(find(page, '#password-field').classList.contains('bad')).toBe(true);
    expect(find<HTMLButtonElement>(page, '#submit').disabled).toBe(false);
  });

  it('#1412 TC10 asks for a new password after a temporary one', async () => {
    const page = openPage(
      {},
      { status: 200, body: { mustChangePassword: true, changeTicket: 'ticket' } },
    );
    signIn(page);
    await vi.waitFor(() => expect(find(page, '#change-password').hidden).toBe(false));
    expect(find(page, '#sign-in').hidden).toBe(true);
  });

  it('#1427 TC1 names no number of minutes to a person signed out for being idle', () => {
    const page = openPage({}, accepted, '?reason=timed-out');
    const banner = find(page, '#banner');
    expect(banner.hidden).toBe(false);
    expect(banner.textContent).toContain('Signed out after a time without activity');
    expect(banner.textContent).not.toMatch(/\d/);
  });
});
