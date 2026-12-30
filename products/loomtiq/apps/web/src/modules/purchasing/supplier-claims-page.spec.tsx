import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import {
  settledWithGoods,
  settledWithoutGoods,
  supplierClaimErrors,
  type SupplierClaimDetail,
} from '@loomtiq/contracts';
import type { SupplierClaimsApi } from '@loomtiq/purchasing/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';
import type { MenuResponse } from '../../session/menu';
import SupplierClaimsPage from './supplier-claims-page';

const wiring = vi.hoisted((): { claims: SupplierClaimsApi | null; actions: string[] } => ({
  claims: null,
  actions: [],
}));

vi.mock('@loomtiq/purchasing/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/purchasing/ui')>()),
  httpSupplierClaimsApi: () => wiring.claims,
  httpPurchasingApi: () => ({
    restClosureReasons: () =>
      Promise.resolve({ rows: [{ code: 'will_not_come', label: 'Will not come' }] }),
  }),
}));

vi.mock('../../session/session', () => ({
  useSession: () => ({
    menu: {
      menus: [{ module: 'purchasing', menu: 'goods-receipt', actions: wiring.actions }],
    } satisfies Pick<MenuResponse, 'menus'>,
  }),
}));

const testId = (tail: number) => `0199b2a0-7c31-7abc-8def-${String(tail).padStart(12, '0')}`;
const northMills = { id: testId(1), code: 'SUP-001', name: 'North Mills' };
const southMills = { id: testId(2), code: 'SUP-002', name: 'South Mills' };
const replacement = { id: testId(3), number: 'GRN-26-0009' };
const pieces = (value: string) => ({ value, unit: 'H87' });

const shortage: SupplierClaimDetail = {
  id: testId(10),
  version: 1,
  status: 'open',
  supplier: northMills,
  purchaseOrder: { id: testId(11), number: 'PO-26-0042' },
  purchaseOrderLineId: testId(12),
  purchaseOrderLineNumber: 2,
  item: { id: testId(13), code: 'BTN-18L', name: 'Button 18L' },
  goodsReceipt: { id: testId(14), number: 'GRN-26-0007' },
  closedExpectedReceiptId: null,
  kind: 'short',
  quantity: pieces('12'),
  openQuantity: pieces('12'),
  reasonCode: 'short_delivery',
  note: 'Two boxes missing',
  claimedOn: '2026-12-28',
  entries: [],
  replacementReceipts: [
    { goodsReceipt: replacement, confirmedOn: '2026-12-29', availableQuantity: pieces('30') },
  ],
};

const closedRest: SupplierClaimDetail = {
  ...shortage,
  id: testId(20),
  status: 'settled',
  supplier: southMills,
  purchaseOrderLineNumber: 5,
  goodsReceipt: null,
  closedExpectedReceiptId: testId(21),
  openQuantity: pieces('0'),
  reasonCode: 'will_not_come',
  entries: [
    {
      id: testId(22),
      kind: 'settled_without_goods',
      quantity: pieces('12'),
      goodsReceipt: null,
      reason: 'Credit note 881',
      by: { id: testId(23), name: 'Asha Rao' },
      at: '2026-12-29T08:30:00.000Z',
    },
  ],
};

let api: { [Method in keyof SupplierClaimsApi]: Mock<SupplierClaimsApi[Method]> };
let stored: SupplierClaimDetail[];

/** Stands in for the server: it filters as the query says, and a settlement changes the claim. */
function claimsServer(): typeof api {
  const find = (claimId: string) => {
    const claim = stored.find(({ id }) => id === claimId);
    if (!claim) throw new Error(`No claim ${claimId}.`);
    return claim;
  };
  const replace = (changed: SupplierClaimDetail) => {
    stored = stored.map((claim) => (claim.id === changed.id ? changed : claim));
    const { id: claimId, version, status, openQuantity } = changed;
    return {
      ok: true,
      result: { commandId: testId(99), claimId, version, status, openQuantity },
    } as const;
  };
  return {
    claims: vi.fn<SupplierClaimsApi['claims']>(({ statuses, supplierId }) =>
      Promise.resolve({
        rows: stored.filter(
          (claim) =>
            (statuses?.includes(claim.status) ?? true) &&
            (supplierId === undefined || claim.supplier.id === supplierId),
        ),
        nextPageToken: null,
      }),
    ),
    claim: vi.fn<SupplierClaimsApi['claim']>((claimId) => Promise.resolve(find(claimId))),
    settleClaim: vi.fn<SupplierClaimsApi['settleClaim']>(({ claimId }) =>
      Promise.resolve(
        replace({
          ...find(claimId),
          version: 2,
          status: 'partly_settled',
          openQuantity: pieces('8'),
        }),
      ),
    ),
    withdrawClaim: vi.fn<SupplierClaimsApi['withdrawClaim']>(({ claimId }) =>
      Promise.resolve(
        replace({ ...find(claimId), version: 2, status: 'withdrawn', openQuantity: pieces('0') }),
      ),
    ),
  };
}

beforeEach(() => {
  stored = [shortage, closedRest];
  api = claimsServer();
  wiring.claims = api;
  wiring.actions = ['view', 'save', 'approve'];
});

afterEach(() => {
  cleanup();
});

function renderPage() {
  return render(
    <UiKitProvider timeZone="UTC">
      <SupplierClaimsPage />
    </UiKitProvider>,
  );
}

const claimsTable = () => screen.findByRole('table', { name: 'Supplier claims' });

async function choose(name: string, option: string | RegExp) {
  await userEvent.click(await screen.findByRole('combobox', { name }));
  await userEvent.click(await screen.findByTitle(option));
}

async function openShortage() {
  renderPage();
  await userEvent.click(
    within(await claimsTable()).getByRole('button', { name: 'PO-26-0042, line 2' }),
  );
  return screen.findByRole('dialog', { name: 'PO-26-0042, line 2' });
}

/** Ant Design gives every open dialog the same title id in tests, so a role query cannot tell two apart. */
async function dialogTitled(title: string): Promise<HTMLElement> {
  const dialog = (await screen.findByText(title)).closest<HTMLElement>('[role="dialog"]');
  if (!dialog) throw new Error(`"${title}" is not the title of a dialog.`);
  return dialog;
}

async function pressInDrawer(name: 'Settle' | 'Withdraw', title: string) {
  await openShortage();
  await userEvent.click(await screen.findByRole('button', { name }));
  return dialogTitled(title);
}

describe('supplier claims page', () => {
  it('#2416 TC1 opens with the claims still open and says what is claimed', async () => {
    renderPage();

    const rows = within(await claimsTable()).getAllByRole('row');
    expect(rows).toHaveLength(2);
    expect(
      within(rows[1] as HTMLElement)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    ).toEqual([
      'PO-26-0042, line 2',
      'SUP-001 North Mills',
      'BTN-18L Button 18L',
      'GRN-26-0007',
      'Short',
      '12 pcs',
      '12 pcs',
      'Short delivery',
      '28 Dec 2026',
      'Open',
    ]);
  });

  it('#2416 TC2 reads the chosen state and supplier from the server', async () => {
    renderPage();
    await claimsTable();

    await choose('State', 'All');
    await screen.findByText('Closed rest');
    expect(screen.getByText('Will not come')).toBeInTheDocument();
    await choose('Supplier', 'SUP-002 South Mills');

    await waitFor(() =>
      expect(api.claims).toHaveBeenLastCalledWith(
        expect.objectContaining({ statuses: undefined, supplierId: southMills.id }),
      ),
    );
    await waitFor(() =>
      expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(2),
    );
  });

  it('#2416 TC3 opens a claim with what was settled of it', async () => {
    renderPage();
    await claimsTable();
    await choose('State', 'Settled');
    await userEvent.click(await screen.findByRole('button', { name: 'PO-26-0042, line 5' }));

    const history = await screen.findByRole('table', { name: 'What was settled or withdrawn' });
    for (const text of ['Asha Rao', 'Settled without goods', '12 pcs', 'Credit note 881']) {
      expect(within(history).getByText(text)).toBeInTheDocument();
    }
    expect(screen.queryByRole('button', { name: 'Settle' })).not.toBeInTheDocument();
  });

  it('#2416 TC4 settles with the goods of a later goods receipt and shows the new state', async () => {
    const dialog = await pressInDrawer('Settle', 'Settle the claim');
    const settle = within(dialog).getByRole('button', { name: 'Settle' });
    await choose('Settled with', 'Goods of a later goods receipt');
    await choose('Goods receipt', /GRN-26-0009/);
    expect(settle).toBeDisabled();
    await userEvent.type(within(dialog).getByRole('textbox', { name: /Quantity/ }), '4');
    await userEvent.click(settle);

    expect(api.settleClaim).toHaveBeenCalledWith(
      expect.objectContaining({
        claimId: shortage.id,
        expectedVersion: 1,
        quantity: pieces('4'),
        settlement: { kind: settledWithGoods, goodsReceiptId: replacement.id },
      }),
    );
    expect(await within(await claimsTable()).findByText('Partly settled')).toBeInTheDocument();
    expect(screen.queryByText('Settle the claim')).not.toBeInTheDocument();
  });

  it('#2416 TC4 settles without goods only with a reason', async () => {
    const dialog = await pressInDrawer('Settle', 'Settle the claim');
    await choose('Settled with', 'No goods, such as a credit');
    await userEvent.type(within(dialog).getByRole('textbox', { name: /Quantity/ }), '4');
    expect(within(dialog).getByRole('button', { name: 'Settle' })).toBeDisabled();
    await userEvent.type(within(dialog).getByRole('textbox', { name: /Reason/ }), 'Credit note 12');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Settle' }));

    expect(api.settleClaim).toHaveBeenCalledWith(
      expect.objectContaining({
        settlement: { kind: settledWithoutGoods, reason: 'Credit note 12' },
      }),
    );
  });

  it('#2416 TC4 offers no goods for a claim of goods that were too many', async () => {
    stored = [{ ...shortage, kind: 'excess' }];
    await pressInDrawer('Settle', 'Settle the claim');
    await userEvent.click(screen.getByRole('combobox', { name: 'Settled with' }));

    expect(await screen.findByTitle('No goods, such as a credit')).toBeInTheDocument();
    expect(screen.queryByTitle('Goods of a later goods receipt')).not.toBeInTheDocument();
  });

  it('#2416 TC5 withdraws a claim only with a reason', async () => {
    const dialog = await pressInDrawer('Withdraw', 'Withdraw the claim');
    const withdraw = within(dialog).getByRole('button', { name: 'Withdraw' });
    expect(withdraw).toBeDisabled();
    await userEvent.type(
      within(dialog).getByRole('textbox', { name: /Reason/ }),
      'Counted wrongly',
    );
    await userEvent.click(withdraw);

    expect(api.withdrawClaim).toHaveBeenCalledWith(
      expect.objectContaining({ expectedVersion: 1, reason: 'Counted wrongly' }),
    );
    expect(await screen.findByText('No supplier claims match.')).toBeInTheDocument();
  });

  it('#2416 TC6 shows neither action without the approve permission', async () => {
    wiring.actions = ['view', 'save'];
    await openShortage();

    expect(await screen.findByText('Two boxes missing')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Settle' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Withdraw' })).not.toBeInTheDocument();
  });

  it('#2416 TC6 denies the page without the goods receipt view permission', () => {
    wiring.actions = ['save'];
    renderPage();

    expect(screen.getByText(/AUTH-005/)).toBeInTheDocument();
    expect(api.claims).not.toHaveBeenCalled();
  });

  it('#2416 TC7 keeps the dialog open with a refusal, and reads the claim again on "Reload"', async () => {
    api.withdrawClaim.mockResolvedValue({ ok: false, failure: supplierClaimErrors.claimNotOpen });
    const dialog = await pressInDrawer('Withdraw', 'Withdraw the claim');
    await userEvent.type(
      within(dialog).getByRole('textbox', { name: /Reason/ }),
      'Counted wrongly',
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Withdraw' }));

    expect(
      await within(dialog).findByText(supplierClaimErrors.claimNotOpen.message),
    ).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reload' }));
    await waitFor(() => expect(api.claim).toHaveBeenCalledTimes(2));
  });

  it('#2416 the page and its dialog have no accessibility faults', async () => {
    await pressInDrawer('Settle', 'Settle the claim');
    const { violations } = await axe.run(document.body, {
      // The shell draws the page's landmark, and jsdom cannot judge colours.
      rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
    });
    expect(violations.map(({ id, nodes }) => [id, nodes[0]?.html])).toEqual([]);
  });
});
