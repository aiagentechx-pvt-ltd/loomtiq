import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import { NoBranchPage, type NoBranchPageProps } from './no-branch-page';

const priya = { name: 'Priya Nair', code: '104382' };
const sent = { branchText: 'Riverside plant', sentAt: '2026-11-18T05:12:00.000Z' };

function renderPage(props: Partial<NoBranchPageProps> = {}) {
  const handlers = {
    onSignOut: vi.fn(),
    onSend: vi.fn(),
    onCheckAgain: vi.fn(),
    onOpen: vi.fn(),
  };
  const view = render(
    <UiKitProvider timeZone="Asia/Kolkata">
      <NoBranchPage
        employee={priya}
        state="never-assigned"
        supportEmail="admin@loomtiq.example"
        {...handlers}
        {...props}
      />
    </UiKitProvider>,
  );
  return { ...view, ...handlers };
}

afterEach(cleanup);

// No pause between actions: each pause is a timer a loaded machine can stretch.
const user = userEvent.setup({ delay: null });

// The first render of the kit is slow. Pay for it here, under the hook's timeout, so no test's own
// timeout carries it.
beforeAll(() => {
  renderPage();
  cleanup();
});

describe('NoBranchPage', () => {
  it('says no branch is assigned yet, offers the request and the support email', () => {
    renderPage();
    expect(screen.getByRole('heading', { name: 'No branch assigned yet' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Request branch access/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'admin@loomtiq.example' }).getAttribute('href')).toBe(
      'mailto:admin@loomtiq.example',
    );
  });

  it('leaves the email lines out when there is no support email', () => {
    renderPage({ supportEmail: undefined });
    expect(screen.queryByText('Or email')).toBeNull();
  });

  it('names the branch that was taken away, or says it plainly when the name is not known', () => {
    renderPage({ state: 'withdrawn', lostBranch: { name: 'Riverside plant' } });
    expect(screen.getByRole('heading', { name: 'Your branch is no longer available' })).toBeTruthy();
    expect(
      screen.getByText(
        'Riverside plant was the only branch you could work in, and it is now closed to you.',
      ),
    ).toBeTruthy();
    cleanup();
    renderPage({ state: 'withdrawn', lostBranch: null });
    expect(screen.getByText('The only branch you could work in is now closed to you.')).toBeTruthy();
  });

  it('opens the form, asks for the branch when it is blank, and sends what was typed', async () => {
    const { onSend } = renderPage();
    await user.click(screen.getByRole('button', { name: /Request branch access/ }));
    expect(screen.getByRole('heading', { name: 'Request branch access' })).toBeTruthy();
    const branch = screen.getByLabelText('Branch you need');
    expect(document.activeElement).toBe(branch);
    await user.click(screen.getByRole('button', { name: /Send request/ }));
    expect(onSend).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toBe(
      'Enter the branch you need, by name or code.',
    );
    expect(branch.getAttribute('aria-invalid')).toBe('true');
    // One change event for the whole entry: typing it key by key is slow on a loaded machine.
    fireEvent.change(branch, { target: { value: '  Riverside plant ' } });
    fireEvent.change(screen.getByLabelText('Note for the support desk (optional)'), {
      target: { value: 'I joined the processing team on 16/11/2026.' },
    });
    branch.focus();
    await user.keyboard('{Enter}');
    expect(onSend).toHaveBeenCalledWith({
      branchText: 'Riverside plant',
      note: 'I joined the processing team on 16/11/2026.',
    });
  });

  it('puts focus back on "Request branch access" after "Go back"', async () => {
    renderPage();
    await user.click(screen.getByRole('button', { name: /Request branch access/ }));
    await user.click(screen.getByRole('button', { name: 'Go back' }));
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: /Request branch access/ }),
    );
  });

  it('holds the form while sending, with no way back', async () => {
    const { rerender } = renderPage();
    await user.click(screen.getByRole('button', { name: /Request branch access/ }));
    fireEvent.change(screen.getByLabelText('Branch you need'), {
      target: { value: 'Riverside plant' },
    });
    rerender(
      <UiKitProvider timeZone="Asia/Kolkata">
        <NoBranchPage
          employee={priya}
          state="never-assigned"
          supportEmail="admin@loomtiq.example"
          sending
          onSignOut={() => {}}
          onSend={() => {}}
          onCheckAgain={() => {}}
          onOpen={() => {}}
        />
      </UiKitProvider>,
    );
    expect(screen.getByRole('button', { name: /Sending request/ }).hasAttribute('disabled')).toBe(
      true,
    );
    expect((screen.getByLabelText('Branch you need') as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Go back' })).toBeNull();
  });

  it('keeps the entries when the request did not reach the server, and says so first', async () => {
    const props = {
      employee: priya,
      state: 'never-assigned' as const,
      supportEmail: 'admin@loomtiq.example',
      onSignOut: () => {},
      onSend: () => {},
      onCheckAgain: () => {},
      onOpen: () => {},
    };
    const { rerender } = render(
      <UiKitProvider>
        <NoBranchPage {...props} />
      </UiKitProvider>,
    );
    await user.click(screen.getByRole('button', { name: /Request branch access/ }));
    fireEvent.change(screen.getByLabelText('Branch you need'), {
      target: { value: 'Riverside plant' },
    });
    rerender(
      <UiKitProvider>
        <NoBranchPage {...props} sendFailed />
      </UiKitProvider>,
    );
    expect(screen.getByText('The request was not sent')).toBeTruthy();
    expect((screen.getByLabelText('Branch you need') as HTMLInputElement).value).toBe('Riverside plant');
    expect(screen.getByRole('button', { name: /Send request again/ })).toBeTruthy();
    expect(screen.getByText('If it keeps failing, email')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Go back' })).toBeNull();
    expect(
      screen.getByText('The request was not sent').closest('[tabindex="-1"]')?.contains(
        document.activeElement,
      ),
    ).toBe(true);
  });

  it('shows a refusal from the API on its field, with focus there', async () => {
    const props = {
      employee: priya,
      state: 'never-assigned' as const,
      onSignOut: () => {},
      onSend: () => {},
      onCheckAgain: () => {},
      onOpen: () => {},
    };
    const { rerender } = render(
      <UiKitProvider>
        <NoBranchPage {...props} />
      </UiKitProvider>,
    );
    await user.click(screen.getByRole('button', { name: /Request branch access/ }));
    rerender(
      <UiKitProvider>
        <NoBranchPage {...props} fieldErrors={{ note: 'noteTooLong' }} />
      </UiKitProvider>,
    );
    expect(screen.getByText('Use at most 500 characters.')).toBeTruthy();
    expect(document.activeElement).toBe(
      screen.getByLabelText('Note for the support desk (optional)'),
    );
  });

  it('shows a waiting request with its facts and "Check again"', async () => {
    const { onCheckAgain } = renderPage({ state: 'waiting', request: sent });
    expect(screen.getByRole('heading', { name: 'Access requested' })).toBeTruthy();
    expect(screen.getByText('Riverside plant')).toBeTruthy();
    expect(screen.getByText('18 Nov 2026, 10:42')).toBeTruthy();
    expect(screen.getByText('Waiting for the support desk')).toBeTruthy();
    expect(screen.getByText('To follow up, email')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /Check again/ }));
    expect(onCheckAgain).toHaveBeenCalled();
  });

  it("shows a declined request with the desk's note, and lets the person ask again", async () => {
    renderPage({
      state: 'declined',
      request: {
        ...sent,
        answeredAt: '2026-11-18T05:45:00.000Z',
        deskNote: 'Processing team access starts on 23/11/2026.',
      },
    });
    expect(screen.getByRole('heading', { name: 'Request not approved' })).toBeTruthy();
    expect(screen.getByText('The support desk did not assign Riverside plant.')).toBeTruthy();
    expect(screen.getByText('18 Nov 2026, 11:15')).toBeTruthy();
    expect(screen.getByText('Processing team access starts on 23/11/2026.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /Request again/ }));
    expect(screen.getByLabelText('Branch you need')).toBeTruthy();
  });

  it('opens the branch an approved request assigned', async () => {
    const { onOpen } = renderPage({
      state: 'approved',
      request: {
        ...sent,
        answeredAt: '2026-11-18T05:45:00.000Z',
        branch: { id: 'b1001', code: '1001', name: 'Riverside plant', division: 'Processing' },
      },
    });
    expect(screen.getByRole('heading', { name: 'Branch assigned' })).toBeTruthy();
    expect(
      screen.getByText('The support desk approved your request on 18 Nov 2026 at 11:15.'),
    ).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /Open Riverside plant/ }));
    expect(onOpen).toHaveBeenCalledWith('b1001');
  });

  it('keeps an approved request without its branch on the waiting page until it can be opened', () => {
    renderPage({ state: 'approved', request: sent });
    expect(screen.getByRole('heading', { name: 'Access requested' })).toBeTruthy();
    expect(screen.getByText('Approved, not yet open to you')).toBeTruthy();
  });
});
