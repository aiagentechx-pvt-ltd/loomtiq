import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PersonFloorState, UserKind } from '@loomtiq/contracts';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { BadgePinPanel, type BadgePinApi } from '@loomtiq/access/ui';

const USER_ID = '0191a0a0-0000-7000-8000-0000000000a1';
const QR_TEXT = 'LQB1.7K2MQ9XP4TDA.Zr3n';
const PIN = '482916';
const OTHER_ID = '0191a0a0-0000-7000-8000-0000000000a2';
const ADMIN = [
  { module: 'access', menu: 'badges', actions: ['view', 'save', 'edit'] },
  { module: 'access', menu: 'pins', actions: ['save'] },
];
const NOTHING: PersonFloorState = { badge: null, pin: 'none' };
const ACTIVE_BADGE = {
  userId: USER_ID,
  issuedAt: '2026-12-01T09:00:00.000Z',
  expiresAt: '2027-03-31T00:00:00.000Z',
};

/** Keeps the state in memory and answers like the server: the secrets come with the issue only. */
function makeApi(start: PersonFloorState = NOTHING): BadgePinApi {
  let state = start;
  return {
    readFloorState: vi.fn<BadgePinApi['readFloorState']>().mockImplementation(async () => ({
      ok: true,
      ['data']: state,
    })),
    issueBadge: vi.fn<BadgePinApi['issueBadge']>().mockImplementation(async () => {
      state = { ...state, badge: ACTIVE_BADGE };
      return { ok: true, ['data']: { ...ACTIVE_BADGE, qrPayload: QR_TEXT } };
    }),
    revokeBadge: vi.fn<BadgePinApi['revokeBadge']>().mockImplementation(async () => {
      state = { ...state, badge: null };
      return { ok: true, ['data']: { userId: USER_ID } };
    }),
    issuePin: vi.fn<BadgePinApi['issuePin']>().mockImplementation(async () => {
      state = { ...state, pin: 'must-change' };
      return {
        ok: true,
        ['data']: {
          userId: USER_ID,
          issuedAt: '2026-12-18T09:00:00.000Z',
          expiresAt: '2026-12-18T17:00:00.000Z',
          temporaryPin: PIN,
        },
      };
    }),
  };
}

function renderPanel(
  api: BadgePinApi,
  grants = ADMIN,
  person: { active?: boolean; userKind?: UserKind } = {},
) {
  return render(
    <UiKitProvider timeZone="UTC">
      <BadgePinPanel
        api={api}
        userId={USER_ID}
        personName="Priya Nair"
        active={person.active ?? true}
        grants={grants}
        userKind={person.userKind}
      />
    </UiKitProvider>,
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('ACC-U02 badge and PIN panel', () => {
  it('ACC-U02 TC1 shows no badge and no PIN for a person with neither', async () => {
    renderPanel(makeApi());
    expect(await screen.findByText('No badge issued')).toBeTruthy();
    expect(screen.getByText('No PIN issued')).toBeTruthy();
  });

  it('ACC-U02 TC1 shows the end date of an active badge and a temporary PIN', async () => {
    renderPanel(makeApi({ badge: ACTIVE_BADGE, pin: 'must-change' }));
    expect(await screen.findByText(/Works until/)).toBeTruthy();
    expect(screen.getByText('Temporary PIN, to be changed at the first sign-in')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Replace badge' })).toBeTruthy();
  });

  it('ACC-U02 TC1 says a badge has no end date, and that the person set their PIN', async () => {
    renderPanel(makeApi({ badge: { ...ACTIVE_BADGE, expiresAt: null }, pin: 'set' }));
    expect(await screen.findByText('Does not expire')).toBeTruthy();
    expect(screen.getByText('PIN set by the person')).toBeTruthy();
  });

  it('ACC-U02 TC1 shows revoked only right after a revoke made in the panel', async () => {
    renderPanel(makeApi({ badge: ACTIVE_BADGE, pin: 'set' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Revoke badge' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Revoke badge' }));
    expect(await screen.findByText('The badge was revoked.')).toBeTruthy();
  });

  it('ACC-U02 TC1 offers no action to someone who may only look', async () => {
    renderPanel(makeApi({ badge: ACTIVE_BADGE, pin: 'set' }), [
      { module: 'access', menu: 'badges', actions: ['view'] },
    ]);
    await screen.findByText(/Works until/);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('ACC-U02 TC2 shows the QR text once and not on a second open of the panel', async () => {
    const api = makeApi();
    const first = renderPanel(api);
    fireEvent.click(await screen.findByRole('button', { name: 'Issue badge' }));
    expect(await screen.findByText(QR_TEXT)).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('Shown once');
    expect(vi.mocked(api.issueBadge).mock.calls[0]?.[0]).toMatchObject({ userId: USER_ID });

    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => {
      expect(screen.queryByText(QR_TEXT)).toBeNull();
    });
    first.unmount();

    renderPanel(api);
    expect(await screen.findByText(/Works until/)).toBeTruthy();
    expect(screen.queryByText(QR_TEXT)).toBeNull();
  });

  it('#661 TC3 keeps the badge code on screen when the backdrop is clicked or Esc is pressed', async () => {
    renderPanel(makeApi());
    fireEvent.click(await screen.findByRole('button', { name: 'Issue badge' }));
    expect(await screen.findByText(QR_TEXT)).toBeTruthy();
    const wrap = screen.getByRole('dialog').parentElement;
    if (!wrap) {
      throw new Error('the dialog has no wrap');
    }
    fireEvent.mouseDown(wrap);
    fireEvent.mouseUp(wrap);
    fireEvent.click(wrap);
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape', keyCode: 27 });
    expect(screen.getByText(QR_TEXT)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => {
      expect(screen.queryByText(QR_TEXT)).toBeNull();
    });
  });

  it('ACC-U02 TC3 keeps the PIN button off until an identity check is chosen, then shows the PIN once', async () => {
    const api = makeApi();
    renderPanel(api);
    const issue = await screen.findByRole('button', { name: 'Issue temporary PIN' });
    expect(issue.hasAttribute('disabled')).toBe(true);

    fireEvent.click(screen.getByRole('radio', { name: 'ID card seen' }));
    expect(issue.hasAttribute('disabled')).toBe(false);
    fireEvent.click(issue);

    expect(await screen.findByText(PIN)).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('Shown once');
    expect(vi.mocked(api.issuePin).mock.calls[0]?.[0]).toMatchObject({
      userId: USER_ID,
      identityCheck: { method: 'id-card-seen' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => {
      expect(screen.queryByText(PIN)).toBeNull();
    });
    expect(
      await screen.findByText('Temporary PIN, to be changed at the first sign-in'),
    ).toBeTruthy();
  });

  it('ACC-U02 TC4 asks before revoking, names the person and revokes only on confirm', async () => {
    const api = makeApi({ badge: ACTIVE_BADGE, pin: 'set' });
    renderPanel(api);
    fireEvent.click(await screen.findByRole('button', { name: 'Revoke badge' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/Priya Nair/)).toBeTruthy();
    expect(api.revokeBadge).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Revoke badge' }));
    await waitFor(() => {
      expect(api.revokeBadge).toHaveBeenCalledWith(
        expect.objectContaining({ userId: USER_ID, commandId: expect.any(String) }),
      );
    });
  });

  it('ACC-U02 TC4 revokes nothing when the question is cancelled', async () => {
    const api = makeApi({ badge: ACTIVE_BADGE, pin: 'set' });
    renderPanel(api);
    fireEvent.click(await screen.findByRole('button', { name: 'Revoke badge' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(api.revokeBadge).not.toHaveBeenCalled();
  });

  it('ACC-U02 TC5 reaches every action with the keyboard alone', async () => {
    const user = userEvent.setup();
    const api = makeApi({ badge: ACTIVE_BADGE, pin: 'none' });
    renderPanel(api);
    await screen.findByRole('button', { name: 'Replace badge' });

    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Replace badge' }));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Revoke badge' }));
    await user.tab();
    expect(document.activeElement).toBe(screen.getAllByRole('radio')[0]);
    await user.keyboard(' ');
    const issuePin = screen.getByRole('button', { name: 'Issue temporary PIN' });
    await user.tab();
    expect(document.activeElement).toBe(issuePin);
    await user.keyboard('{Enter}');
    expect(await screen.findByText(PIN)).toBeTruthy();
  });

  it('#658 TC1 offers no PIN and no new badge for an inactive person but keeps badge revoke', async () => {
    renderPanel(makeApi({ badge: ACTIVE_BADGE, pin: 'none' }), ADMIN, { active: false });
    expect(await screen.findByText('Reactivate the user before issuing a PIN.')).toBeTruthy();
    expect(screen.getByText('Reactivate the user before issuing a badge.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Issue temporary PIN' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Replace badge' })).toBeNull();
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Revoke badge' })).toBeTruthy();
  });

  it('#660 TC5 offers no Issue badge button for an inactive person with no badge', async () => {
    renderPanel(makeApi(), ADMIN, { active: false });
    expect(await screen.findByText('Reactivate the user before issuing a badge.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Issue badge' })).toBeNull();
  });

  it('#660 TC3 shows a supplier user a note and no badge or PIN action', async () => {
    const api = makeApi({ badge: ACTIVE_BADGE, pin: 'set' });
    renderPanel(api, ADMIN, { userKind: 'supplier' });
    expect(
      await screen.findByText(
        'Supplier users sign in on the supplier portal. They have no floor badge or PIN.',
      ),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Issue badge' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Issue temporary PIN' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Revoke badge' })).toBeNull();
    expect(screen.queryByText('Reactivate the user before issuing a PIN.')).toBeNull();
    expect(api.readFloorState).not.toHaveBeenCalled();
  });

  it('#660 TC3 shows an inactive supplier user the note and not the reactivate advice', async () => {
    renderPanel(makeApi(), ADMIN, { active: false, userKind: 'supplier' });
    expect(await screen.findByText(/Supplier users sign in on the supplier portal/)).toBeTruthy();
    expect(screen.queryByText('Reactivate the user before issuing a badge.')).toBeNull();
  });

  it('#660 TC4 shows the field message of a refused PIN issue instead of the top message', async () => {
    const api = makeApi();
    vi.mocked(api.issuePin).mockResolvedValue({
      ok: false,
      failure: {
        code: 'WRITE-001',
        message: 'The request is not valid.',
        fields: [{ field: 'user', message: 'Reactivate the user before issuing a PIN.' }],
      },
    });
    renderPanel(api);
    fireEvent.click(await screen.findByRole('radio', { name: 'Video call' }));
    fireEvent.click(screen.getByRole('button', { name: 'Issue temporary PIN' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe('Reactivate the user before issuing a PIN.');
    expect(screen.queryByText('The request is not valid.')).toBeNull();
  });

  it('#658 TC1 offers the PIN for an active person', async () => {
    renderPanel(makeApi());
    expect(await screen.findByRole('button', { name: 'Issue temporary PIN' })).toBeTruthy();
    expect(screen.queryByText('Reactivate the user before issuing a PIN.')).toBeNull();
  });

  it('ACC-U02 TC2 still shows the QR text when the state read after the issue fails', async () => {
    const api = makeApi();
    renderPanel(api);
    fireEvent.click(await screen.findByRole('button', { name: 'Issue badge' }));
    vi.mocked(api.readFloorState).mockResolvedValue({
      ok: false,
      failure: { code: 'WRITE-001', message: 'down' },
    });
    // The read that follows the issue fails: the secret must not disappear behind an error.
    expect(await screen.findByText(QR_TEXT)).toBeTruthy();
    expect(await screen.findByText(/may be out of date/)).toBeTruthy();
  });

  it('ACC-U02 TC2 tells the admin when the badge was already issued and its code is gone', async () => {
    const api = makeApi();
    vi.mocked(api.issueBadge).mockResolvedValue({
      ok: true,
      ['data']: { ...ACTIVE_BADGE, qrPayload: null },
    });
    renderPanel(api);
    fireEvent.click(await screen.findByRole('button', { name: 'Issue badge' }));
    expect(await screen.findByText(/Replace the badge to get a new code/)).toBeTruthy();
  });

  it('ACC-U02 TC3 tells the admin when the PIN was already issued and cannot be shown', async () => {
    const api = makeApi();
    vi.mocked(api.issuePin).mockResolvedValue({
      ok: true,
      ['data']: {
        expiresAt: '2026-12-18T17:00:00.000Z',
        temporaryPin: null,
      },
    });
    renderPanel(api);
    fireEvent.click(await screen.findByRole('radio', { name: 'Video call' }));
    fireEvent.click(screen.getByRole('button', { name: 'Issue temporary PIN' }));
    expect(await screen.findByText(/Issue a new PIN/)).toBeTruthy();
  });

  it('ACC-U02 TC1 does not carry a revoke over to another person', async () => {
    const api = makeApi({ badge: ACTIVE_BADGE, pin: 'set' });
    const view = renderPanel(api);
    fireEvent.click(await screen.findByRole('button', { name: 'Revoke badge' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Revoke badge' }));
    expect(await screen.findByText('The badge was revoked.')).toBeTruthy();

    view.rerender(
      <UiKitProvider timeZone="UTC">
        <BadgePinPanel
          api={api}
          userId={OTHER_ID}
          personName="Ravi Kulkarni"
          active
          grants={ADMIN}
          userKind={undefined}
        />
      </UiKitProvider>,
    );
    await waitFor(() => {
      expect(api.readFloorState).toHaveBeenCalledWith(OTHER_ID);
    });
    expect(await screen.findByText('No badge issued')).toBeTruthy();
    expect(screen.queryByText('The badge was revoked.')).toBeNull();
  });

  it('ACC-U02 TC4 keeps a refused revoke inside the open question and changes nothing', async () => {
    const api = makeApi({ badge: ACTIVE_BADGE, pin: 'set' });
    vi.mocked(api.revokeBadge).mockResolvedValue({
      ok: false,
      failure: { code: 'WRITE-002', message: 'Not found.' },
    });
    renderPanel(api);
    fireEvent.click(await screen.findByRole('button', { name: 'Revoke badge' }));
    const dialog = await screen.findByRole('dialog');
    const reads = vi.mocked(api.readFloorState).mock.calls.length;
    fireEvent.click(within(dialog).getByRole('button', { name: 'Revoke badge' }));
    expect(await within(dialog).findByText('Not found.')).toBeTruthy();
    expect(screen.getByRole('dialog')).toBeTruthy();
    await waitFor(() => {
      expect(vi.mocked(api.readFloorState).mock.calls.length).toBeGreaterThan(reads);
    });
    expect(screen.queryByText('The badge was revoked.')).toBeNull();
  });

  it('ACC-U02 TC1 shows the failure and changes nothing when the badge cannot be issued', async () => {
    const api = makeApi();
    vi.mocked(api.issueBadge).mockRejectedValue(new Error('offline'));
    renderPanel(api);
    fireEvent.click(await screen.findByRole('button', { name: 'Issue badge' }));
    expect(await screen.findByText('The badge was not issued. Try again.')).toBeTruthy();
    expect(screen.getByText('No badge issued')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('ACC-U02 TC3 shows the failure and changes nothing when the PIN cannot be issued', async () => {
    const api = makeApi();
    vi.mocked(api.issuePin).mockResolvedValue({
      ok: false,
      failure: { code: 'WRITE-001', message: 'The person is inactive.' },
    });
    renderPanel(api);
    fireEvent.click(await screen.findByRole('radio', { name: 'Video call' }));
    fireEvent.click(screen.getByRole('button', { name: 'Issue temporary PIN' }));
    expect(await screen.findByText('The person is inactive.')).toBeTruthy();
    expect(screen.getByText('No PIN issued')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('ACC-U02 TC2 reuses the command id when an issue is retried and uses a fresh one after success', async () => {
    const api = makeApi();
    vi.mocked(api.issueBadge).mockRejectedValueOnce(new Error('offline'));
    renderPanel(api);
    fireEvent.click(await screen.findByRole('button', { name: 'Issue badge' }));
    await screen.findByText('The badge was not issued. Try again.');
    fireEvent.click(screen.getByRole('button', { name: 'Issue badge' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Done' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Replace badge' }));
    await waitFor(() => {
      expect(api.issueBadge).toHaveBeenCalledTimes(3);
    });
    const ids = vi.mocked(api.issueBadge).mock.calls.map(([body]) => body.commandId);
    expect(ids[1]).toBe(ids[0]);
    expect(ids[2]).not.toBe(ids[0]);
  });

  it('ACC-U02 TC5 puts focus on a stable heading after a revoke and after the secret closes', async () => {
    const api = makeApi({ badge: ACTIVE_BADGE, pin: 'set' });
    renderPanel(api);
    fireEvent.click(await screen.findByRole('button', { name: 'Revoke badge' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Revoke badge' }));
    await waitFor(() => {
      expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'ID badges' }));
    });

    fireEvent.click(await screen.findByRole('button', { name: 'Issue badge' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Done' }));
    await waitFor(() => {
      expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'ID badges' }));
    });
  });
});
