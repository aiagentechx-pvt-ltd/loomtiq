import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { Link, MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  dispositionMessages,
  qualityDecisionErrors,
  qualityStockKeyErrors,
  qualityLimits,
  qualityMessages,
} from '@loomtiq/contracts';
import {
  decidedRequestSample,
  DispositionScreen,
  inspectionPlacesSample,
  MemoryQualityApi,
  readyRequestSample,
  type QualityDecisionApi,
} from '@loomtiq/quality/ui';
import { UiKitProvider, type UiKitProviderProps } from '@loomtiq/ui/shell';
import type { MenuResponse } from '../../session/menu';
import DispositionPage from './disposition-page';

const pageState = vi.hoisted(() => ({
  menu: null as MenuResponse | null,
  api: null as QualityDecisionApi | null,
}));

// The page reads useSession(); the menu grants are the only input these tests vary.
vi.mock('../../session/session', () => ({
  useSession: () => ({ menu: pageState.menu }),
}));

vi.mock('@loomtiq/quality/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@loomtiq/quality/ui')>();
  return {
    ...actual,
    httpQualityApi: () => pageState.api,
    httpInspectionApi: () => new actual.MemoryInspectionApi(),
  };
});

afterEach(cleanup);

function renderScreen(options: {
  api?: QualityDecisionApi;
  requestId?: string;
  canDecide?: boolean;
  colorScheme?: UiKitProviderProps['colorScheme'];
}) {
  const onDecided = vi.fn();
  const view = render(
    <UiKitProvider timeZone="UTC" colorScheme={options.colorScheme ?? 'light'}>
      <DispositionScreen
        api={options.api ?? new MemoryQualityApi()}
        requestId={options.requestId ?? readyRequestSample.requestId}
        canDecide={options.canDecide ?? true}
        onDecided={onDecided}
      />
    </UiKitProvider>,
  );
  return { ...view, onDecided };
}

describe('disposition screen', () => {
  it('QA-T01b TC1 INS-U6 TC1 shows one heading naming the lot, and the facts in the subtitle', async () => {
    renderScreen({});
    await screen.findByRole('heading', { level: 1, name: 'Lot LOT-7 — result & disposition' });
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(
      screen.getByText('INSP-00001 · SUP-001 First Supplier · ITEM-100 Steel bolt M8 · 12.5 KG'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Request summary' })).not.toBeInTheDocument();
  });

  it('INS-U6 TC3 shows Decision needed for a ready request and the state word otherwise', async () => {
    const urgent = { ...readyRequestSample, priority: 'urgent' as const, isOverdue: true };
    const { unmount } = renderScreen({ api: new MemoryQualityApi([urgent]) });
    const title = await screen.findByRole('heading', {
      level: 1,
      name: 'Lot LOT-7 — result & disposition',
    });
    const header = title.closest<HTMLElement>('.lq-page-heading');
    if (!header) {
      throw new Error('The page heading container was not found');
    }
    expect(within(header).getByText('Decision needed')).toBeInTheDocument();
    expect(within(header).getByText('Urgent')).toBeInTheDocument();
    expect(within(header).getByText('Overdue')).toBeInTheDocument();
    unmount();

    renderScreen({ requestId: decidedRequestSample.requestId });
    expect(await screen.findByText('Decided')).toBeInTheDocument();
    expect(screen.queryByText('Decision needed')).not.toBeInTheDocument();
  });

  it('INS-T06 TC1 shows where the lot is in the subtitle, and nothing when it has no place', async () => {
    const placed = { ...readyRequestSample, place: inspectionPlacesSample[0] ?? null };
    const { unmount } = renderScreen({ api: new MemoryQualityApi([placed]) });
    expect(await screen.findByText(/· At INS-01 Inspection area$/)).toBeInTheDocument();
    unmount();

    renderScreen({ api: new MemoryQualityApi([{ ...readyRequestSample, place: null }]) });
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByText(/· At /)).not.toBeInTheDocument();
    expect(screen.queryByText('Place')).not.toBeInTheDocument();
  });

  it('QUA-U5 TC3 says in the subtitle how many handling units the request covers', async () => {
    const units = { ...readyRequestSample, unitCount: 3 };
    renderScreen({ api: new MemoryQualityApi([units]) });
    expect(await screen.findByText(/· Handling units: 3$/)).toBeInTheDocument();
  });

  it('#1643 TC6 names every lot in the heading and lists the units of each', async () => {
    const lots = [
      { code: 'LOT-A', quantity: { value: '5', unit: 'KG' }, handlingUnitCodes: ['UNIT-1'] },
      {
        code: 'LOT-B',
        quantity: { value: '7.5', unit: 'KG' },
        handlingUnitCodes: ['UNIT-2', 'UNIT-3'],
      },
    ];
    renderScreen({ api: new MemoryQualityApi([{ ...readyRequestSample, lots, unitCount: 3 }]) });

    await screen.findByRole('heading', {
      level: 1,
      name: 'Lots LOT-A, LOT-B — result & disposition',
    });
    const table = screen.getByRole('table', { name: 'Lots in this request' });
    expect(
      within(table).getByRole('row', { name: 'LOT-A 5 KG 0 of 1 UNIT-1' }),
    ).toBeInTheDocument();
    expect(
      within(table).getByRole('row', { name: 'LOT-B 7.5 KG 0 of 2 UNIT-2, UNIT-3' }),
    ).toBeInTheDocument();
  });

  it('#1643 TC2 shows no table of lots for a request of one lot', async () => {
    renderScreen({});
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('table', { name: 'Lots in this request' })).not.toBeInTheDocument();
  });

  it('RCV-T12 TC1 INS-U7 TC3 shows the package that weighed outside tolerance, with its reason', async () => {
    renderScreen({});
    const section = await screen.findByRole('region', { name: 'Receiving findings' });
    const row = within(section).getByRole('row', { name: /PK-01/ });
    expect(within(row).getByText('Gross weight')).toBeInTheDocument();
    expect(within(row).getByText('31 kg')).toBeInTheDocument();
    expect(within(row).getByText('30.2 kg')).toBeInTheDocument();
    expect(within(row).getByText('−0.8 kg (−2.6%)')).toBeInTheDocument();
    expect(within(row).getByText('±2%')).toBeInTheDocument();
    expect(within(row).getByText('Moisture')).toBeInTheDocument();
  });

  it('RCV-T12 TC2 INS-U7 TC3 shows no findings section when the lot has none', async () => {
    renderScreen({ api: new MemoryQualityApi(), requestId: decidedRequestSample.requestId });
    await screen.findByRole('heading', { name: 'Lot LOT-7 — result & disposition' });
    expect(screen.queryByRole('region', { name: 'Receiving findings' })).not.toBeInTheDocument();
  });

  it('RCV-T12 TC3 INS-U7 TC3 shows an inline error when findings fail, and Release still works', async () => {
    const api = new MemoryQualityApi();
    vi.spyOn(api, 'findings').mockRejectedValue(new Error('down'));
    const { onDecided } = renderScreen({ api });
    expect(
      await screen.findByText('The receiving findings could not be loaded.'),
    ).toBeInTheDocument();
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Release' }));
    expect(await screen.findByText('Released')).toBeInTheDocument();
    expect(onDecided).toHaveBeenCalledTimes(1);
  });

  it('INS-U7 TC1 shows four tiles with "—" and the reason for each', async () => {
    renderScreen({});
    await screen.findByRole('heading', { level: 1, name: 'Lot LOT-7 — result & disposition' });
    const reasons = [
      ['Sample units inspected', 'Sampling plan is not set up yet'],
      ['Lot average score', 'Characteristic results are not recorded yet'],
      ['Failed units', 'Characteristic results are not recorded yet'],
      ['Groups', 'Grouping by result is not set up yet'],
    ] as const;
    for (const [label, reason] of reasons) {
      const tile = screen.getByText(label).parentElement;
      expect(tile).not.toBeNull();
      if (tile === null) return;
      expect(within(tile).getByText('—')).toBeInTheDocument();
      expect(within(tile).getByText(reason)).toBeInTheDocument();
    }
  });

  it('INS-U7 TC2 shows the results card with its legend and the nothing-yet message', async () => {
    renderScreen({});
    const card = await screen.findByRole('region', { name: 'Test results by sample unit' });
    expect(within(card).getByText('Pass')).toBeInTheDocument();
    expect(within(card).getByText('Within tolerance, flagged')).toBeInTheDocument();
    expect(within(card).getByText('Fail')).toBeInTheDocument();
    expect(within(card).getByText('No results are recorded for this lot yet.')).toBeInTheDocument();
    expect(
      within(card).getByText(
        "Recording results against the standard's characteristics is not built yet.",
      ),
    ).toBeInTheDocument();
  });

  it('INS-U7 TC4 puts the tiles, the results, the findings and the effect in that order', async () => {
    renderScreen({});
    const findings = await screen.findByRole('region', { name: 'Receiving findings' });
    const results = screen.getByRole('region', { name: 'Test results by sample unit' });
    const firstTile = screen.getByText('Sample units inspected');
    const follows = Node.DOCUMENT_POSITION_FOLLOWING;
    expect(firstTile.compareDocumentPosition(results) & follows).toBeTruthy();
    expect(results.compareDocumentPosition(findings) & follows).toBeTruthy();
    const effect = screen.getByRole('region', { name: 'What this changes' });
    expect(findings.compareDocumentPosition(effect) & follows).toBeTruthy();
  });

  it('QA-T01b TC1 INS-U6 TC5 shows loading, an error and not found', async () => {
    const { unmount } = renderScreen({ requestId: 'no-such-request' });
    expect(await screen.findByText('This inspection request was not found.')).toBeInTheDocument();
    unmount();
    const failing = new MemoryQualityApi();
    vi.spyOn(failing, 'request').mockRejectedValue(new Error('down'));
    renderScreen({ api: failing });
    expect(
      await screen.findByText('The inspection request could not be loaded.'),
    ).toBeInTheDocument();
  });

  it('QA-T01b TC2 INS-U8 TC2 releases once and tells the host', async () => {
    const api = new MemoryQualityApi();
    const decide = vi.spyOn(api, 'decide');
    const { onDecided } = renderScreen({ api });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Release' }));
    expect(await screen.findByText('Released')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Release' })).not.toBeInTheDocument();
    expect(onDecided).toHaveBeenCalledTimes(1);
    expect(decide).toHaveBeenCalledTimes(1);
  });

  it('QA-T01b TC3 INS-U8 TC3 refuses a reject with no reason and rejects with one', async () => {
    const api = new MemoryQualityApi();
    const decide = vi.spyOn(api, 'decide');
    renderScreen({ api });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('radio', { name: 'Reject the lot' }));
    await user.click(screen.getByRole('button', { name: 'Confirm reject' }));
    expect(await screen.findByText(dispositionMessages.rejectNeedsReason)).toBeInTheDocument();
    expect(decide).not.toHaveBeenCalled();
    await user.type(
      screen.getByRole('textbox', { name: /Reason for rejecting/ }),
      'Failed the visual check',
    );
    await user.click(screen.getByRole('button', { name: 'Confirm reject' }));
    expect(await screen.findByText('Rejected')).toBeInTheDocument();
    expect(decide).toHaveBeenCalledTimes(1);
  });

  it('QA-T01b TC4 INS-U8 TC10 offers no buttons for a decided request or a user without the right', async () => {
    const decided = renderScreen({ requestId: decidedRequestSample.requestId });
    expect(await screen.findByText('This request has already been decided.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Release' })).not.toBeInTheDocument();
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument();
    decided.unmount();
    renderScreen({ canDecide: false });
    expect(
      await screen.findByRole('heading', { name: 'Lot LOT-7 — result & disposition' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Decision needed')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Release' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reject' })).not.toBeInTheDocument();
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Disposition' })).not.toBeInTheDocument();
  });

  it('INS-U8 TC1 lists the five choices in order, three of them turned off with their reasons', async () => {
    renderScreen({});
    const group = await screen.findByRole('radiogroup', { name: 'Disposition' });
    const radios = within(group).getAllByRole('radio');
    expect(radios.map((radio) => radio.getAttribute('aria-checked'))).toEqual([
      'true',
      'false',
      'false',
      'false',
      'false',
    ]);
    expect(radios.map((radio) => radio.textContent)).toEqual([
      'Release the lot12.5 KG becomes available.',
      'Partial releaseRelease the units that passed and reject the ones you tick.Not available yet: results per sample unit are not recorded.',
      'Hold and inspect moreNothing moves. A new request asks for further units of the lot.Finish the inspection before asking for more units.',
      'Reject the lot12.5 KG becomes blocked as rejected. Give a reason.',
      "ConcessionNot available yet: a concession needs a second person's approval, which is not set up.",
    ]);
    expect(radios.filter((radio) => radio.hasAttribute('disabled'))).toHaveLength(3);
    expect(within(group).getByRole('radio', { name: 'Release the lot' })).toBeEnabled();
    expect(within(group).getByRole('radio', { name: 'Reject the lot' })).toBeEnabled();
  });

  it('INS-U8 TC2 starts with Release chosen and names the remarks field Remarks', async () => {
    renderScreen({});
    expect(await screen.findByRole('radio', { name: 'Release the lot' })).toBeChecked();
    expect(screen.getByRole('textbox', { name: /Remarks/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Confirm reject' })).not.toBeInTheDocument();
  });

  it('INS-U8 TC4 sends the release remarks trimmed, or null when empty', async () => {
    const user = userEvent.setup();
    const remarksSent: unknown[] = [];
    for (const typed of ['  Looks fine  ', '   ']) {
      const api = new MemoryQualityApi();
      const decide = vi.spyOn(api, 'decide');
      const { unmount } = renderScreen({ api });
      await user.type(await screen.findByRole('textbox', { name: /Remarks/ }), typed);
      await user.click(screen.getByRole('button', { name: 'Release' }));
      await screen.findByText('Released');
      remarksSent.push(decide.mock.calls[0]?.[0].reason);
      unmount();
    }
    expect(remarksSent).toEqual(['Looks fine', null]);
  });

  it('INS-U8 TC5 refuses 201 characters with the too-long message and sends nothing', async () => {
    const api = new MemoryQualityApi();
    const decide = vi.spyOn(api, 'decide');
    renderScreen({ api });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('textbox', { name: /Remarks/ }));
    await user.paste('x'.repeat(qualityLimits.reasonLength + 1));
    await user.click(screen.getByRole('button', { name: 'Release' }));
    expect(await screen.findByText(qualityMessages.reasonTooLong)).toBeInTheDocument();
    expect(decide).not.toHaveBeenCalled();
  });

  it('INS-U8 TC7 #967 TC4 makes a new command id after each refusal', async () => {
    const api = new MemoryQualityApi();
    const decide = vi
      .spyOn(api, 'decide')
      .mockResolvedValue({ ok: false, failure: qualityDecisionErrors.requestNotReady });
    renderScreen({ api });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Release' }));
    await screen.findByText(qualityDecisionErrors.requestNotReady.message);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Release' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Release' }));
    await waitFor(() => expect(decide).toHaveBeenCalledTimes(2));
    await user.click(screen.getByRole('radio', { name: 'Reject the lot' }));
    await user.type(screen.getByRole('textbox', { name: /Reason for rejecting/ }), 'Damaged');
    await user.click(screen.getByRole('button', { name: 'Confirm reject' }));
    await waitFor(() => expect(decide).toHaveBeenCalledTimes(3));
    const ids = decide.mock.calls.map(([command]) => command.commandId);
    expect(new Set(ids).size).toBe(3);
  });

  it('INS-U8 TC8 does not let a turned-off tile be chosen, and its reason is its description', async () => {
    renderScreen({});
    const partial = await screen.findByRole('radio', { name: 'Partial release' });
    expect(partial).toBeDisabled();
    expect(partial).toHaveAccessibleDescription(
      /Not available yet: results per sample unit are not recorded\.$/,
    );
    await userEvent.setup().click(partial);
    expect(screen.getByRole('radio', { name: 'Release the lot' })).toBeChecked();
    expect(partial).not.toBeChecked();
  });

  it('INS-U8 TC9 offers no Save draft, because the decision has one step and no draft', async () => {
    renderScreen({});
    await screen.findByRole('button', { name: 'Release' });
    expect(screen.queryByRole('button', { name: 'Save draft' })).toBeNull();
  });

  it('QA-T01b TC5 INS-U8 TC6 shows the message of a request that is not ready', async () => {
    const api = new MemoryQualityApi();
    vi.spyOn(api, 'decide').mockResolvedValue({
      ok: false,
      failure: qualityDecisionErrors.requestNotReady,
    });
    renderScreen({ api });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Release' }));
    expect(
      await screen.findByText(qualityDecisionErrors.requestNotReady.message),
    ).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Release' })).toBeEnabled());
  });

  it.each([
    {
      testCase: '#900 TC1',
      cause: 'more is on hold than was asked for',
      refusal: qualityDecisionErrors.heldStockNotCovered,
      difference: 'LOT-7: 55 KGM / 50 KGM',
    },
    {
      testCase: '#1185 TC5',
      cause: 'another request would be left short',
      refusal: qualityDecisionErrors.heldStockShort,
      difference: 'LOT-7: 100 KGM / 160 KGM',
    },
  ])('$testCase names the lot and both quantities when $cause', async ({ refusal, difference }) => {
    const api = new MemoryQualityApi();
    const { code, message } = refusal;
    vi.spyOn(api, 'decide').mockResolvedValue({
      ok: false,
      failure: {
        code,
        message,
        fields: [{ field: 'requestId', message: `${message} ${difference}` }],
      },
    });
    renderScreen({ api });
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Release' }));
    expect(
      await screen.findByText(`(on hold / requested): ${difference}`, { exact: false }),
    ).toBeInTheDocument();
  });

  it('#1151 TC1 names the other request that holds the same stock', async () => {
    const api = new MemoryQualityApi();
    const { code, message } = qualityStockKeyErrors.underInspection;
    vi.spyOn(api, 'decide').mockResolvedValue({
      ok: false,
      failure: { code, message, fields: [{ field: 'action', message: `${message} INSP-00001` }] },
    });
    renderScreen({ api });
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Release' }));
    expect(
      await screen.findByText('Request INSP-00001 holds the same stock', { exact: false }),
    ).toBeInTheDocument();
  });

  it('#76 TC1 says the material is awaited for a requested request and shows no form', async () => {
    const api = new MemoryQualityApi([{ ...readyRequestSample, state: 'requested' }]);
    renderScreen({ api });
    expect(
      await screen.findByText('Waiting for the material to reach a quality location'),
    ).toBeInTheDocument();
    expect(screen.queryByText('This request has already been decided.')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Release' })).not.toBeInTheDocument();
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument();
  });

  it('#76 TC2 still says a decided request has already been decided', async () => {
    renderScreen({ requestId: decidedRequestSample.requestId });
    expect(await screen.findByText('This request has already been decided.')).toBeInTheDocument();
    expect(
      screen.queryByText('Waiting for the material to reach a quality location'),
    ).not.toBeInTheDocument();
  });

  it('#76 TC3 INS-U9 TC6 shows the decision form for a ready request', async () => {
    renderScreen({});
    expect(await screen.findByRole('button', { name: 'Release' })).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it.each(['light', 'dark'] as const)(
    'QA-T01b TC7 INS-U6 TC7 INS-U7 TC5 INS-U8 TC11 has no axe violations with Reject chosen in %s',
    async (scheme) => {
      const { container } = renderScreen({ colorScheme: scheme });
      const user = userEvent.setup();
      await user.click(await screen.findByRole('radio', { name: 'Reject the lot' }));
      await screen.findByRole('textbox', { name: /Reason for rejecting/ });
      const results = await axe.run(container, { resultTypes: ['violations'] });
      expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
    },
  );
});

function menuWith(grants: MenuResponse['menus']): MenuResponse {
  return {
    user: { id: 'user-1', loginId: 'EMP-0001', tenantId: 'tenant-1' },
    activeBranchId: 'branch-a',
    assignment: { level: 'branch', branchId: 'branch-a' },
    branches: ['branch-a'],
    menus: grants,
    accessExpiresAt: '2099-01-01T00:00:00.000Z',
  };
}

const decisionGrant = { module: 'quality', menu: 'disposition', actions: ['save'] };
const stockGrant = { module: 'inventory', menu: 'stock', actions: ['view'] };

async function releaseOnPage(options: { grants: MenuResponse['menus']; api: QualityDecisionApi }) {
  pageState.menu = menuWith(options.grants);
  pageState.api = options.api;
  render(
    <UiKitProvider timeZone="UTC">
      <MemoryRouter initialEntries={[`/quality/requests/${readyRequestSample.requestId}`]}>
        <Routes>
          <Route path="/quality/requests/*" element={<DispositionPage />} />
          <Route path="/quality/worklist" element={<p>worklist-opened</p>} />
          <Route path="/inventory/stock" element={<p>stock-opened</p>} />
        </Routes>
        <Link to="/quality/requests/other-request">Open other request</Link>
      </MemoryRouter>
    </UiKitProvider>,
  );
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Release' }));
  await screen.findByText('Released');
  return user;
}

describe('decision effect', () => {
  it('QA-T13 TC1 INS-U9 TC2 says what release and reject do to the lot quantity', async () => {
    renderScreen({});
    const effect = await screen.findByRole('region', { name: 'What this changes' });
    expect(within(effect).getByText('If released, 12.5 KG becomes available.')).toBeInTheDocument();
    expect(
      within(effect).getByText('If rejected, 12.5 KG becomes blocked as rejected.'),
    ).toBeInTheDocument();
  });

  it('QA-T13 TC2 INS-U9 TC3 shows no panel for a decided request', async () => {
    renderScreen({ requestId: decidedRequestSample.requestId });
    await screen.findByText('This request has already been decided.');
    expect(screen.queryByRole('region', { name: 'What this changes' })).not.toBeInTheDocument();
  });

  it('QA-T13 TC2 INS-U9 TC3 hides the panel once the inspector decides on the page', async () => {
    await releaseOnPage({ grants: [decisionGrant], api: new MemoryQualityApi() });
    expect(screen.queryByRole('region', { name: 'What this changes' })).not.toBeInTheDocument();
    expect(screen.queryByText('Decision needed')).not.toBeInTheDocument();
  });

  it('INS-U9 TC1 names the meter after the chosen tile and the lot quantity', async () => {
    renderScreen({});
    const effect = await screen.findByRole('region', { name: 'What this changes' });
    expect(within(effect).getByRole('img', { name: 'Available: 12.5 KG' })).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('radio', { name: 'Reject the lot' }));
    expect(
      within(effect).getByRole('img', { name: 'Blocked as rejected: 12.5 KG' }),
    ).toBeInTheDocument();
  });

  it('INS-U9 TC4 says no approval step is set up', async () => {
    renderScreen({});
    const approvals = await screen.findByRole('region', { name: 'Approvals' });
    expect(
      within(approvals).getByText(
        'No approval step is set up. The decision applies when it is submitted.',
      ),
    ).toBeInTheDocument();
  });

  it('INS-U9 TC5 shows the stock change as one real row and four rows that are not set up', async () => {
    renderScreen({});
    const after = await screen.findByRole('region', { name: 'After the decision' });
    const rows = within(after).getAllByRole('listitem');
    expect(rows).toHaveLength(5);
    expect(rows[0]).toHaveTextContent('Stock status changes in inventory');
    expect(rows[0]).not.toHaveTextContent('Not set up');
    expect(within(after).getAllByText('Not set up')).toHaveLength(4);
  });

  it('INS-U9 (D11) shows What this changes without the form for a user without the right', async () => {
    renderScreen({ canDecide: false });
    expect(await screen.findByRole('region', { name: 'What this changes' })).toBeInTheDocument();
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument();
  });

  it.each(['light', 'dark'] as const)(
    'INS-U9 TC7 has no axe violations with Release chosen in %s',
    async (scheme) => {
      const { container } = renderScreen({ colorScheme: scheme });
      await screen.findByRole('region', { name: 'After the decision' });
      const results = await axe.run(container, { resultTypes: ['violations'] });
      expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
    },
  );
});

describe('after a decision', () => {
  it('QA-T12 TC1 offers the worklist and stock after a release that moved stock', async () => {
    const user = await releaseOnPage({
      grants: [decisionGrant, stockGrant],
      api: new MemoryQualityApi(),
    });
    expect(screen.getByRole('button', { name: 'Back to the worklist' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Open stock' }));
    expect(await screen.findByText('stock-opened')).toBeInTheDocument();
  });

  it('QA-T12 TC1 leads back to the worklist', async () => {
    const user = await releaseOnPage({
      grants: [decisionGrant, stockGrant],
      api: new MemoryQualityApi(),
    });
    await user.click(screen.getByRole('button', { name: 'Back to the worklist' }));
    expect(await screen.findByText('worklist-opened')).toBeInTheDocument();
  });

  it('QA-T12 TC2 offers only the worklist when the decision moved no stock', async () => {
    const api = new MemoryQualityApi();
    const realDecide = api.decide.bind(api);
    vi.spyOn(api, 'decide').mockImplementation(async (command) => {
      const outcome = await realDecide(command);
      return outcome.ok ? { ok: true, result: { ...outcome.result, movementId: null } } : outcome;
    });
    await releaseOnPage({ grants: [decisionGrant, stockGrant], api });
    expect(screen.getByRole('button', { name: 'Back to the worklist' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open stock' })).not.toBeInTheDocument();
  });

  it('QA-T12 TC3 offers no stock link to a user without the stock grant', async () => {
    await releaseOnPage({ grants: [decisionGrant], api: new MemoryQualityApi() });
    expect(screen.getByRole('button', { name: 'Back to the worklist' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open stock' })).not.toBeInTheDocument();
  });

  it('QA-T12 TC4 shows no links when another request is opened after a decision', async () => {
    const user = await releaseOnPage({
      grants: [decisionGrant, stockGrant],
      api: new MemoryQualityApi(),
    });
    await user.click(screen.getByRole('link', { name: 'Open other request' }));
    expect(await screen.findByText('This inspection request was not found.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Back to the worklist' })).not.toBeInTheDocument();
  });
});
