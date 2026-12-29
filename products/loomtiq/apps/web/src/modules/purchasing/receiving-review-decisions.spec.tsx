import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createPurchasingReceivingSample,
  MemoryPurchasingApi,
  ReceivingScreen,
  receivingSampleIds,
  receivingSampleLocations,
  receivingSamplePeople,
  receivingSampleReasons,
} from '@loomtiq/purchasing/ui';
import { newCommandId } from '@loomtiq/ui/form';
import { UiKitProvider, type UiKitProviderProps } from '@loomtiq/ui/shell';

afterEach(() => {
  cleanup();
});

function receivingScreen(api: MemoryPurchasingApi) {
  return (
    <ReceivingScreen
      api={api}
      expectedReceiptId={receivingSampleIds.expectedReceipt}
      defaultLocationId={receivingSampleIds.location}
      locations={receivingSampleLocations}
      reasonOptions={receivingSampleReasons}
      canApprove={false}
      onConfirmed={vi.fn()}
    />
  );
}

function renderReceiving(
  api: MemoryPurchasingApi,
  colorScheme: UiKitProviderProps['colorScheme'] = 'light',
) {
  const screenUnderTest = receivingScreen(api);
  return render(
    <UiKitProvider timeZone="UTC" colorScheme={colorScheme}>
      {screenUnderTest}
    </UiKitProvider>,
  );
}

function newApi() {
  return new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id });
}

/** A delivery whose two lines are the same item, as when it is ordered twice or in two variants. */
function apiWithTwoLinesOfOneItem() {
  const sample = createPurchasingReceivingSample();
  const [orderLine] = sample.purchaseOrder.lines;
  const [expectedLine] = sample.expectedReceipt.lines;
  if (!orderLine || !expectedLine) throw new Error('The sample has no line to repeat.');
  const secondLineId = orderLine.lineId.replace(/.{4}$/, '0abc');
  sample.purchaseOrder.lines.push({ ...orderLine, lineId: secondLineId, lineNumber: 2 });
  sample.expectedReceipt.lines.push({
    ...expectedLine,
    lineId: expectedLine.lineId.replace(/.{4}$/, '0abc'),
    purchaseOrderLineId: secondLineId,
  });
  return new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id, sample });
}

const workHeading = /^ER-\S+ · /;
const reviewHeading = /^Review & confirm — ER-/;
const decisionName = /^Decision, /;
const ALLOW = 'Allow (accept as is)';
const KEEP_OPEN = 'Keep open (still expected)';

async function choose(selectName: string | RegExp, optionLabel: string) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: selectName }));
  const matches = await screen.findAllByTitle(optionLabel);
  const option = matches.at(-1);
  if (!option) throw new Error(`No option titled ${optionLabel}.`);
  fireEvent.click(option);
}

async function startOnWorkPage(api: MemoryPurchasingApi, counted?: string) {
  renderReceiving(api);
  await screen.findByRole('heading', { name: workHeading });
  if (counted !== undefined) {
    fireEvent.change(screen.getByLabelText(/^Counted/), { target: { value: counted } });
  }
}

async function addDiscrepancy(
  kind: 'Short' | 'Damaged' | 'Excess',
  quantity: string,
  lineIndex = 0,
) {
  const openers = screen.getAllByRole('button', { name: 'Add discrepancy' });
  const opener = openers.at(lineIndex);
  if (!opener) throw new Error(`There is no line ${lineIndex + 1} to add a discrepancy to.`);
  fireEvent.click(opener);
  if (kind !== 'Short') await choose('Kind', kind);
  fireEvent.change(screen.getByLabelText(/^Quantity/), { target: { value: quantity } });
  fireEvent.click(screen.getByRole('button', { name: 'Add' }));
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).toBeNull();
  });
}

async function openReview() {
  fireEvent.click(screen.getByRole('button', { name: 'Review & confirm GRN' }));
  await screen.findByRole('heading', { name: reviewHeading });
  await screen.findByRole('table', { name: 'Discrepancies to decide' });
}

/** The discrepancies of the draft the server stored, in line order. */
async function savedDiscrepancies(api: MemoryPurchasingApi) {
  const expected = await api.expectedReceipt(receivingSampleIds.expectedReceipt);
  const draft = expected?.openGoodsReceiptId
    ? await api.goodsReceipt(expected.openGoodsReceiptId)
    : null;
  return draft?.lines.flatMap((line) => line.discrepancies) ?? [];
}

function rowOf(text: string): HTMLElement {
  const table = screen.getByRole('table', { name: 'Discrepancies to decide' });
  const row = within(table).getByText(text).closest('tr');
  if (!row) throw new Error(`${text} is not in a table row.`);
  return row;
}

describe('review decision table', () => {
  it('RCV-U9 TC1 lists a discrepancy, an unresolved count and the weights beyond tolerance with the mockup columns', async () => {
    await startOnWorkPage(newApi(), '96.000');
    await addDiscrepancy('Damaged', '1');
    await openReview();

    const columns = within(screen.getByRole('table', { name: 'Discrepancies to decide' }))
      .getAllByRole('columnheader')
      .map((header) => header.textContent);
    expect(columns).toEqual([
      'Select',
      'Package or item',
      'Issue',
      'Supplier',
      'Actual',
      'Variance',
      'Evidence',
      'Decision',
    ]);
    expect(within(rowOf('Damaged')).getByText('−1 PCS')).toBeInTheDocument();
    expect(within(rowOf('Count short')).getByText('−4 PCS')).toBeInTheDocument();
    expect(screen.getAllByText('Weight mismatch')).toHaveLength(2);
  });

  it('RCV-U9 TC2 saves a Return decision with the draft', async () => {
    const api = newApi();
    await startOnWorkPage(api);
    await addDiscrepancy('Damaged', '1');
    await openReview();

    await choose(decisionName, 'Return to supplier');
    expect((await savedDiscrepancies(api)).at(0)?.disposition).toBe('claim');
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));

    await waitFor(async () => {
      expect((await savedDiscrepancies(api)).at(0)?.disposition).toBe('return');
    });
  });

  it('RCV-U9 TC3 offers no Allow for a damaged discrepancy', async () => {
    await startOnWorkPage(newApi());
    await addDiscrepancy('Damaged', '1');
    await openReview();

    fireEvent.mouseDown(screen.getByRole('combobox', { name: decisionName }));

    await screen.findAllByTitle('Return to supplier');
    expect(screen.getAllByTitle('Send to inspection').length).toBeGreaterThan(0);
    expect(screen.queryAllByTitle(ALLOW)).toHaveLength(0);
  });

  it('RCV-U9 TC4 applies Allow to the selected short row, skips the damaged row and names it', async () => {
    const api = newApi();
    await startOnWorkPage(api, '96.000');
    await addDiscrepancy('Short', '4');
    await addDiscrepancy('Damaged', '1');
    await openReview();

    for (const box of screen.getAllByRole('checkbox', { name: /^Select / })) fireEvent.click(box);
    await choose('Decision to apply', ALLOW);
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));

    const alert = await screen.findByText(
      /^"Allow \(accept as is\)" cannot be applied to these rows/,
    );
    expect(alert).toHaveTextContent(/Damaged 2$/);
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(async () => {
      const saved = await savedDiscrepancies(api);
      expect(saved.map((discrepancy) => [discrepancy.kind, discrepancy.disposition])).toEqual([
        ['short', 'accept'],
        ['damaged', 'claim'],
      ]);
    });
  });

  it('#2114 TC3 TC5 saves "Keep open", and the row and the line say so in words', async () => {
    const api = newApi();
    await startOnWorkPage(api, '90.000');
    await addDiscrepancy('Short', '10');
    await openReview();
    const approvalHint = 'Someone with the approve permission must confirm this.';
    expect(screen.getByText(approvalHint)).toBeInTheDocument();

    await choose(decisionName, KEEP_OPEN);

    expect(screen.queryByText(approvalHint)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(async () => {
      expect((await savedDiscrepancies(api)).at(0)?.disposition).toBe('keep_open');
    });
    cleanup();
    await startOnWorkPage(api);
    expect(screen.getByText(/Keep open \(still expected\)/)).toBeInTheDocument();
    await openReview();
    expect(within(rowOf('Short')).getByText(KEEP_OPEN)).toBeInTheDocument();
  });

  it('#2114 TC4 keeps the selected short row open and names the excess row it leaves', async () => {
    const api = newApi();
    await startOnWorkPage(api, '96.000');
    await addDiscrepancy('Short', '4');
    await addDiscrepancy('Excess', '1');
    await openReview();

    for (const box of screen.getAllByRole('checkbox', { name: /^Select / })) fireEvent.click(box);
    await choose('Decision to apply', KEEP_OPEN);
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));

    expect(
      await screen.findByText(/^"Keep open \(still expected\)" cannot be applied/),
    ).toHaveTextContent(/Excess 2$/);
    expect(within(rowOf('Short')).getByText(KEEP_OPEN)).toBeInTheDocument();
  });

  it('#2114 TC6 still asks for a decision on a short count with none recorded', async () => {
    await startOnWorkPage(newApi(), '96.000');
    await openReview();

    expect(within(rowOf('Count short')).getByRole('button')).toHaveTextContent('Add discrepancy');
  });

  it('RCV-U9 TC5 shows a weight beyond tolerance with its difference and no decision', async () => {
    await startOnWorkPage(newApi());
    await openReview();

    const [finding] = screen.getAllByText('Weight mismatch');
    const row = finding?.closest('tr');
    if (!row) throw new Error('The weight finding is not in a table row.');
    expect(within(row).getByText(/^[+−][\d.]+ kg \([+−][\d.]+%\)$/)).toBeInTheDocument();
    expect(within(row).getByText('No decision needed')).toBeInTheDocument();
    expect(within(row).getByText('It does not change what is posted.')).toBeInTheDocument();
    expect(within(row).queryByRole('combobox')).toBeNull();
    expect(within(row).queryByRole('checkbox')).toBeNull();
  });

  it('RCV-U9 TC6 opens Add discrepancy for an unresolved count and shows the row as a discrepancy after it is added', async () => {
    await startOnWorkPage(newApi(), '96.000');
    await openReview();

    fireEvent.click(screen.getByRole('button', { name: /^Add discrepancy, / }));
    await screen.findByRole('dialog');
    fireEvent.change(screen.getByLabelText(/^Quantity/), { target: { value: '4' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await screen.findByRole('heading', { name: workHeading });
    await openReview();

    expect(screen.queryByText('Count short')).toBeNull();
    expect(screen.getByRole('combobox', { name: decisionName })).toBeInTheDocument();
  });

  it('#2355 TC1 offers to record the rest of an excess that is too small', async () => {
    await startOnWorkPage(newApi(), '104.000');
    await addDiscrepancy('Excess', '1');
    await openReview();

    expect(within(rowOf('Count over')).getByText('+3 PCS')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Add discrepancy, / }));
    await screen.findByRole('dialog');
  });

  it('#2359 TC4 names the issue on the button that adds the discrepancy', async () => {
    await startOnWorkPage(newApi(), '96.000');
    await openReview();

    const button = within(rowOf('Count short')).getByRole('button');

    expect(button).toHaveAccessibleName(/^Add discrepancy, .+, Count short$/);
  });

  it('RCV-U9 TC7 turns the decision controls off once the receipt is confirmed', async () => {
    await startOnWorkPage(newApi());
    await addDiscrepancy('Damaged', '1');
    await openReview();

    fireEvent.click(screen.getByRole('button', { name: 'Confirm GRN' }));
    await screen.findByText(/Confirmed as GRN-/);

    expect(screen.getByRole('combobox', { name: decisionName })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: /^Select / })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();
    expect(screen.getByRole('combobox', { name: 'Decision to apply' })).toBeDisabled();
  });

  it('RCV-U9 TC8 shows the accepted quantity the server saved and does not work it out from a decision', async () => {
    const api = newApi();
    const read = api.goodsReceipt.bind(api);
    let acceptedByServer = '91.000000';
    vi.spyOn(api, 'goodsReceipt').mockImplementation(async (id) => {
      const draft = await read(id);
      return (
        draft && {
          ...draft,
          lines: draft.lines.map((line) => ({
            ...line,
            acceptedQuantity: { value: acceptedByServer, unit: line.acceptedQuantity.unit },
          })),
        }
      );
    });
    await startOnWorkPage(api);
    await addDiscrepancy('Damaged', '1');
    await openReview();

    expect(screen.getByText('Accepted to stock, as last saved')).toBeInTheDocument();
    expect(screen.getByText(/^line 1, ITEM-001: 91 PCS$/)).toBeInTheDocument();
    await choose(decisionName, 'Return to supplier');
    expect(screen.getByText(/^line 1, ITEM-001: 91 PCS$/)).toBeInTheDocument();

    acceptedByServer = '85.000000';
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByText(/^line 1, ITEM-001: 85 PCS$/)).toBeInTheDocument();
  });

  it('RCV-U9 TC9 says there is nothing to decide when no discrepancy, count or weight needs one', async () => {
    const api = newApi();
    vi.spyOn(api, 'receivedPackages').mockImplementation((goodsReceiptId) =>
      Promise.resolve({ goodsReceiptId, rows: [], reasonsMissing: 0 }),
    );
    await startOnWorkPage(api);

    fireEvent.click(screen.getByRole('button', { name: 'Review & confirm GRN' }));

    expect(await screen.findByText('Nothing to decide')).toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'Discrepancies to decide' })).toBeNull();
  });

  it('RCV-U9 fix: two lines of one item have distinct names on every control', async () => {
    renderReceiving(apiWithTwoLinesOfOneItem());
    await screen.findByRole('heading', { name: workHeading });
    await addDiscrepancy('Damaged', '1', 0);
    await addDiscrepancy('Damaged', '1', 1);
    await openReview();

    const names = (role: 'checkbox' | 'combobox') =>
      screen
        .getAllByRole(role, { name: /ITEM-001/ })
        .map((control) => control.getAttribute('aria-label'));
    expect(names('checkbox')).toEqual([
      'Select line 1, ITEM-001, Damaged 1',
      'Select line 2, ITEM-001, Damaged 1',
    ]);
    expect(names('combobox')).toEqual([
      'Decision, line 1, ITEM-001, Damaged 1',
      'Decision, line 2, ITEM-001, Damaged 1',
    ]);
    expect(screen.getByText(/^line 1, ITEM-001: /)).toBeInTheDocument();
    expect(screen.getByText(/^line 2, ITEM-001: /)).toBeInTheDocument();
  });

  it('RCV-U9 fix: a failed packages read keeps the discrepancy rows and says so above them', async () => {
    const api = newApi();
    vi.spyOn(api, 'receivedPackages').mockRejectedValue(new Error('offline'));
    await startOnWorkPage(api);
    await addDiscrepancy('Damaged', '1');
    await openReview();

    expect(screen.getByText('The packages could not be loaded.')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: decisionName })).toBeInTheDocument();
  });

  it('RCV-U9 fix: saving the draft clears the selected rows', async () => {
    await startOnWorkPage(newApi());
    await addDiscrepancy('Damaged', '1');
    await openReview();

    fireEvent.click(screen.getByRole('checkbox', { name: /^Select / }));
    expect(screen.getByRole('checkbox', { name: /^Select / })).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));

    await waitFor(() => {
      expect(screen.getByRole('checkbox', { name: /^Select / })).not.toBeChecked();
    });
  });

  it.each(['light', 'dark'] as const)(
    'RCV-U9 TC10 has no axe violations in the %s scheme with every row kind and the skipped alert showing',
    async (scheme) => {
      const api = newApi();
      const { container } = renderReceiving(api, scheme);
      await screen.findByRole('heading', { name: workHeading });
      fireEvent.change(screen.getByLabelText(/^Counted/), { target: { value: '96.000' } });
      await addDiscrepancy('Damaged', '1');
      await saveThenFlagElsewhere(api);
      await openReview();
      fireEvent.click(screen.getByRole('checkbox', { name: /^Select / }));
      await choose('Decision to apply', ALLOW);
      fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
      await screen.findByText(/^"Allow \(accept as is\)" cannot be applied/);

      const result = await axe.run(container, { resultTypes: ['violations'] });

      expect(result.violations).toEqual([]);
    },
  );
});

const sidePhotoId = '0199b2a0-7c31-7abc-8def-0000000000a1';
const topPhotoId = '0199b2a0-7c31-7abc-8def-0000000000a2';

/** Saves the draft; then another person flags one of its packages, which this page has not read. */
async function saveThenFlagElsewhere(api: MemoryPurchasingApi) {
  fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
  await screen.findByRole('table', { name: 'Packages' });
  const expected = await api.expectedReceipt(receivingSampleIds.expectedReceipt);
  const flagged = createPurchasingReceivingSample().receivedPackages[1];
  if (!expected?.openGoodsReceiptId || !flagged) throw new Error('There is no draft to flag.');
  const answer = await api.flagPackageIssue({
    commandId: newCommandId(),
    goodsReceiptId: expected.openGoodsReceiptId,
    packageId: flagged.packageId,
    reasonCode: 'torn',
    photoFileIds: [sidePhotoId, topPhotoId],
  });
  expect(answer.ok).toBe(true);
}

/** A delivery with no package weighed yet, so only a flag can be a finding. */
function apiWithoutWeightFindings() {
  const sample = createPurchasingReceivingSample();
  sample.receivedPackages.forEach((row) => {
    row.weighing = null;
  });
  return new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id, sample });
}

describe('a flagged package on the review page', () => {
  it('#1752 TC1 lists a flagged package, also one flagged since the page read the draft', async () => {
    const api = apiWithoutWeightFindings();
    await startOnWorkPage(api);
    await saveThenFlagElsewhere(api);
    await openReview();

    const row = rowOf('PKG-000002');
    expect(row).toHaveTextContent('Flagged: Torn');
    expect(row).toHaveTextContent('Photos: 2');
    expect(row).toHaveTextContent('No decision needed');
    expect(within(row).queryByRole('combobox')).not.toBeInTheDocument();
  });

  it('#1752 TC1 does not open the review when the flagged packages cannot be read', async () => {
    const api = apiWithoutWeightFindings();
    await startOnWorkPage(api);
    await saveThenFlagElsewhere(api);
    const read = vi.spyOn(api, 'goodsReceipt').mockRejectedValueOnce(new Error('offline'));
    const notRead =
      'The package issues could not be read, so the review was not opened. Try again.';

    fireEvent.click(screen.getByRole('button', { name: 'Review & confirm GRN' }));
    expect(await screen.findByText(notRead)).toBeInTheDocument();
    read.mockRestore();
    await openReview();

    expect(screen.queryByText(notRead)).not.toBeInTheDocument();
  });

  it('#1752 TC2 does not block the confirm', async () => {
    const api = apiWithoutWeightFindings();
    await startOnWorkPage(api);
    await saveThenFlagElsewhere(api);
    await openReview();

    const confirm = screen.getByRole('button', { name: 'Confirm GRN' });
    expect(confirm).toBeEnabled();
    fireEvent.click(confirm);

    expect(await screen.findByText(/Confirmed as GRN-/)).toBeInTheDocument();
    expect(rowOf('PKG-000002')).toHaveTextContent('Flagged: Torn');
  });

  it('#1752 TC3 says there is nothing to decide when no package is flagged', async () => {
    await startOnWorkPage(apiWithoutWeightFindings());
    fireEvent.click(screen.getByRole('button', { name: 'Review & confirm GRN' }));

    expect(await screen.findByText('Nothing to decide')).toBeInTheDocument();
    expect(screen.queryByText(/^Flagged: /)).not.toBeInTheDocument();
  });
});
