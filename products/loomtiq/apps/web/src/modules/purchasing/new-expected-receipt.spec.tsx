import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { purchasingCommandErrors } from '@loomtiq/contracts';
import {
  httpPurchasingApi,
  MemoryPurchasingApi,
  NewExpectedReceipt,
  receivingSamplePeople,
  type PurchasingApi,
} from '@loomtiq/purchasing/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';
import type { MenuResponse } from '../../session/menu';
import { bodyOf, busyGateway, expiredSignIn, type FetchStub } from '../lost-answer-fixtures';
import { SignedIn } from '../signed-in';
import InboundPage from './inbound-page';
import NewExpectedReceiptPage from './new-expected-receipt-page';

const page = vi.hoisted((): { api: PurchasingApi | null; actions: string[] } => ({
  api: null,
  actions: [],
}));

vi.mock('@loomtiq/purchasing/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@loomtiq/purchasing/ui')>();
  return {
    ...actual,
    httpPurchasingApi: (fetchImpl?: typeof fetch) =>
      page.api ?? actual.httpPurchasingApi(fetchImpl),
  };
});

vi.mock('../../session/session', () => ({
  useSession: () => ({
    menu: {
      menus: [{ module: 'purchasing', menu: 'expected-receipt', actions: page.actions }],
    } satisfies Pick<MenuResponse, 'menus'>,
  }),
}));

const memoryApi = () =>
  new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id });

beforeEach(() => {
  localStorage.clear();
  page.api = null;
  page.actions = ['view', 'save', 'edit'];
});
afterEach(cleanup);

function openScreen(api: PurchasingApi, { onSaved = vi.fn(), onBack = vi.fn() } = {}) {
  cleanup();
  render(
    <SignedIn>
      <NewExpectedReceipt api={api} onSaved={onSaved} onBack={onBack} />
    </SignedIn>,
  );
  return { onSaved, onBack };
}

async function pickSupplier(name: string) {
  fireEvent.mouseDown(await screen.findByRole('combobox', { name: /Supplier/ }));
  const option = (await screen.findAllByTitle(name)).at(-1);
  if (!option) throw new Error(`No supplier ${name} is offered.`);
  await userEvent.click(option);
}

/** The sample supplier with one line in a unit counted whole and one in a unit with six decimals. */
async function chooseSupplier(name = 'SUP-002 Second Supplier') {
  await pickSupplier(name);
  await screen.findByRole('table', { name: 'Open order lines' });
}

const wholeUnitLine = 'PO-0013 line 1';
const tickLine = (line: string) =>
  userEvent.click(screen.getByRole('checkbox', { name: `Use ${line}` }));
const quantityOf = (line: string) => screen.getByRole('textbox', { name: `Quantity of ${line}` });
const typeQuantity = (line: string, value: string) =>
  fireEvent.change(quantityOf(line), { target: { value } });
const saveButton = () => screen.getByRole('button', { name: /Save and submit$/ });
const arrivalDate = () => screen.getByRole('textbox', { name: /Arrival date/ });

function enterArrivalDate() {
  fireEvent.mouseDown(arrivalDate());
  fireEvent.change(arrivalDate(), { target: { value: '2026-12-28' } });
  fireEvent.keyDown(arrivalDate(), { key: 'Enter', keyCode: 13 });
}

async function fillIn() {
  await chooseSupplier();
  await tickLine(wholeUnitLine);
  enterArrivalDate();
}

function renderBoardAndEntry(path: string) {
  render(
    <UiKitProvider timeZone="UTC">
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/purchasing/inbound" element={<InboundPage />} />
          <Route path="/purchasing/inbound/new" element={<NewExpectedReceiptPage />} />
        </Routes>
      </MemoryRouter>
    </UiKitProvider>,
  );
}

describe('opening a new expected receipt', () => {
  it('#38 TC1 the board button opens it, and a supplier lists its open lines', async () => {
    page.api = memoryApi();
    renderBoardAndEntry('/purchasing/inbound');

    await userEvent.click(await screen.findByRole('button', { name: '+ New ASN' }));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'New expected receipt' }),
    ).toBeInTheDocument();
    await chooseSupplier();

    expect(screen.getByRole('checkbox', { name: 'Use PO-0013 line 1' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Use PO-0013 line 2' })).toBeInTheDocument();
  });

  it.each([{ actions: ['view'] }, { actions: ['view', 'save'] }, { actions: ['view', 'edit'] }])(
    '#38 TC1 with only $actions it is neither offered nor opened',
    async ({ actions }) => {
      page.api = memoryApi();
      page.actions = actions;
      renderBoardAndEntry('/purchasing/inbound');
      await screen.findByRole('table', { name: 'Inbound' });
      expect(screen.queryByRole('button', { name: '+ New ASN' })).toBeNull();
      cleanup();

      renderBoardAndEntry('/purchasing/inbound/new');

      expect(await screen.findByText(/AUTH-005/)).toBeInTheDocument();
    },
  );

  it('#38 TC1 another supplier starts with no line chosen', async () => {
    openScreen(memoryApi());
    await chooseSupplier();
    await tickLine(wholeUnitLine);

    await chooseSupplier('SUP-001 First Supplier');
    await chooseSupplier();

    expect(screen.getByRole('checkbox', { name: `Use ${wholeUnitLine}` })).not.toBeChecked();
  });

  it('#38 TC10 with no open order line there is nothing to save', async () => {
    const api = memoryApi();
    vi.spyOn(api, 'openOrderSuppliers').mockResolvedValue({ rows: [] });
    openScreen(api);

    expect(await screen.findByText('No supplier has an open order line.')).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();
  });

  it('#38 TC10 a failed read of the open lines shows Try again and no form', async () => {
    const api = memoryApi();
    const read = vi.spyOn(api, 'openOrderLines').mockRejectedValueOnce(new Error('No network.'));
    openScreen(api);
    await pickSupplier('SUP-002 Second Supplier');

    const retry = await screen.findByRole('button', { name: 'Try again' });
    expect(screen.queryByRole('textbox', { name: /Arrival date/ })).toBeNull();
    expect(saveButton()).toBeDisabled();

    await userEvent.click(retry);
    expect(await screen.findByRole('table', { name: 'Open order lines' })).toBeInTheDocument();
    expect(read).toHaveBeenCalledTimes(2);
  });
});

describe('the quantity of a chosen line', () => {
  it('#38 TC2 12.5 in a unit without decimals is refused, and 12 clears it', async () => {
    openScreen(memoryApi());
    await chooseSupplier();
    await tickLine(wholeUnitLine);
    expect(quantityOf(wholeUnitLine)).toHaveValue('100');

    typeQuantity(wholeUnitLine, '12.5');
    expect(screen.getByText('pcs allows at most 0 decimals.')).toBeInTheDocument();
    expect(quantityOf(wholeUnitLine)).toHaveValue('12.5');
    expect(saveButton()).toBeDisabled();

    typeQuantity(wholeUnitLine, '12');
    expect(screen.queryByText('pcs allows at most 0 decimals.')).toBeNull();
    expect(saveButton()).toBeEnabled();
  });

  it('#38 TC3 an open quantity its unit does not allow is filled in as it is and refused', async () => {
    const api = memoryApi();
    const readLines = api.openOrderLines.bind(api);
    vi.spyOn(api, 'openOrderLines').mockImplementation(async (query) => {
      const lines = await readLines(query);
      const rows = lines.rows.map((row) => ({
        ...row,
        openQuantity: { value: '7.5', unit: 'H87' },
        declaredOnOtherExpectedReceipts: { value: '0', unit: 'H87' },
        unitDecimals: 0,
      }));
      return { ...lines, rows };
    });
    openScreen(api);
    await chooseSupplier();

    await tickLine(wholeUnitLine);

    expect(quantityOf(wholeUnitLine)).toHaveValue('7.5');
    expect(screen.getByText('pcs allows at most 0 decimals.')).toBeInTheDocument();
  });
});

describe('save and submit', () => {
  it('#38 TC5 saves and submits once each, and goes back to the board', async () => {
    const api = memoryApi();
    const save = vi.spyOn(api, 'saveExpectedReceipt');
    const submit = vi.spyOn(api, 'submitExpectedReceipt');
    page.api = api;
    renderBoardAndEntry('/purchasing/inbound/new');
    await fillIn();

    await userEvent.click(saveButton());

    expect(await screen.findByRole('table', { name: 'Inbound' })).toBeInTheDocument();
    expect(save).toHaveBeenCalledOnce();
    expect(submit).toHaveBeenCalledOnce();
    const [saved] = save.mock.calls[0] ?? [];
    const [submitted] = submit.mock.calls[0] ?? [];
    expect(saved).toMatchObject({
      expectedArrivalDate: '2026-12-28',
      supplierDocumentRef: null,
      vehicleRef: null,
      lines: [{ quantity: { value: '100', unit: 'H87' }, units: [] }],
    });
    expect(submitted?.expectedVersion).toBe(1);
    expect(submitted?.commandId).not.toBe(saved?.commandId);
    const receipt = await api.expectedReceipt(submitted?.expectedReceiptId ?? '');
    expect(receipt?.status).toBe('submitted');
  });

  it('#38 TC9 without an arrival date the field says it is required and nothing is sent', async () => {
    const api = memoryApi();
    const save = vi.spyOn(api, 'saveExpectedReceipt');
    openScreen(api);
    await chooseSupplier();
    await tickLine(wholeUnitLine);
    expect(arrivalDate()).toHaveValue('');

    await userEvent.click(saveButton());

    expect(screen.getByText('The arrival date is required.')).toBeInTheDocument();
    expect(save).not.toHaveBeenCalled();
  });

  it('#38 TC9 without a supplier and a line both are asked for', async () => {
    openScreen(memoryApi());
    await screen.findByRole('combobox', { name: /Supplier/ });

    await userEvent.click(saveButton());

    expect(screen.getByText('Choose a supplier.')).toBeInTheDocument();
    expect(screen.getByText('Choose 1 to 500 order lines.')).toBeInTheDocument();
  });

  it.each([
    { refusal: purchasingCommandErrors.tooManyDecimals, field: 'lines.0.quantity', near: 'line' },
    {
      refusal: purchasingCommandErrors.declaredBeyondTolerance,
      field: 'lines.0.quantity',
      near: 'line',
    },
    { refusal: purchasingCommandErrors.supplierInactive, field: 'supplierId', near: 'supplier' },
  ])('#38 TC7 $refusal.code is shown by the $near', async ({ refusal, field, near }) => {
    const api = memoryApi();
    vi.spyOn(api, 'saveExpectedReceipt').mockResolvedValue({
      ok: false,
      failure: { ...refusal, fields: [{ field, message: 'Words of the server.' }] },
    });
    openScreen(api);
    await fillIn();

    await userEvent.click(saveButton());

    const words = await screen.findByText(refusal.message);
    const place =
      near === 'line'
        ? quantityOf(wholeUnitLine).closest('td')
        : screen.getByRole('combobox', { name: /Supplier/ }).closest('.lq-field');
    expect(place).toContainElement(words);
    expect(saveButton()).toBeEnabled();
  });
});

const savedAnswer = (commandId: string) =>
  Response.json({
    ['data']: { commandId, expectedReceiptId: '0199b2a0-7c31-7abc-8def-600000000001', version: 1 },
  });

/** The sample's open orders, with the save and the submit sent through the real http client. */
function apiOver(fetchImpl: FetchStub): PurchasingApi {
  const { saveExpectedReceipt, submitExpectedReceipt } = httpPurchasingApi(fetchImpl);
  return Object.assign(memoryApi(), { saveExpectedReceipt, submitExpectedReceipt });
}

/** Answers each request in turn; a commandId is taken from the request it answers. */
function answering(...answers: ((commandId: string) => Response)[]): FetchStub {
  const fetchImpl: FetchStub = vi.fn<typeof fetch>();
  return fetchImpl.mockImplementation(async () => {
    const index = fetchImpl.mock.calls.length - 1;
    const answer = answers[index];
    if (!answer) throw new Error(`Request ${index + 1} was not expected.`);
    return answer(bodyOf(fetchImpl, index).commandId);
  });
}

const pathsOf = (fetchImpl: FetchStub) => fetchImpl.mock.calls.map(([path]) => String(path));
const savePath = '/v1/purchasing/expected-receipts';
const submitPath = `${savePath}/0199b2a0-7c31-7abc-8def-600000000001/submit`;
const voidedRefusal = () =>
  Response.json({ code: 'expected_receipt_voided', message: 'Voided.' }, { status: 422 });

describe('a save or submit that does not finish', () => {
  it('#38 TC6 a save whose answer is lost is sent again with the same id and body', async () => {
    const fetchImpl = answering(busyGateway, savedAnswer, savedAnswer);
    const { onSaved } = openScreen(apiOver(fetchImpl));
    await fillIn();
    await userEvent.click(saveButton());
    await screen.findByText(/The result is not known/);
    expect(quantityOf(wholeUnitLine)).toBeDisabled();

    await userEvent.click(saveButton());

    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(pathsOf(fetchImpl)).toEqual([savePath, savePath, submitPath]);
    expect(bodyOf(fetchImpl, 1)).toEqual(bodyOf(fetchImpl, 0));
  });

  it('#38 TC6 a refused submit is sent again alone, for the same receipt', async () => {
    const fetchImpl = answering(savedAnswer, voidedRefusal, savedAnswer);
    const { onSaved, onBack } = openScreen(apiOver(fetchImpl));
    await fillIn();
    await userEvent.click(saveButton());
    await screen.findByText('The expected receipt is saved, but its submit is not confirmed.');
    expect(screen.getByText('The expected receipt was voided.')).toBeInTheDocument();
    expect(quantityOf(wholeUnitLine)).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Back to inbound' }));
    expect(onBack).toHaveBeenCalledOnce();

    await userEvent.click(screen.getByRole('button', { name: /Submit again$/ }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(pathsOf(fetchImpl)).toEqual([savePath, submitPath, submitPath]);
    expect(bodyOf(fetchImpl, 2)).toEqual(bodyOf(fetchImpl, 1));
  });

  it.each([
    { reason: 'refused', answer: voidedRefusal },
    { reason: 'turned away by an ended sign-in', answer: expiredSignIn },
    { reason: 'lost', answer: busyGateway },
  ])('#38 TC6 a submit that was $reason is offered again after a reload', async ({ answer }) => {
    const fetchImpl = answering(savedAnswer, answer, savedAnswer, savedAnswer);
    openScreen(apiOver(fetchImpl));
    await fillIn();
    await userEvent.click(saveButton());
    await screen.findByText('The expected receipt is saved, but its submit is not confirmed.');

    const { onSaved } = openScreen(apiOver(fetchImpl));
    await userEvent.click(await screen.findByRole('button', { name: 'Send it again' }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(pathsOf(fetchImpl)).toEqual([savePath, submitPath, savePath, submitPath]);
    expect(bodyOf(fetchImpl, 2)).toEqual(bodyOf(fetchImpl, 0));
    expect(bodyOf(fetchImpl, 3)).toEqual(bodyOf(fetchImpl, 1));
  });
});

describe('letting go of a receipt that was not submitted', () => {
  it('#38 TC6 says a draft may stay behind, then opens an empty form and sends nothing', async () => {
    const fetchImpl = answering(savedAnswer, busyGateway);
    openScreen(apiOver(fetchImpl));
    await fillIn();
    await userEvent.click(saveButton());
    await screen.findByText('The expected receipt is saved, but its submit is not confirmed.');

    openScreen(apiOver(fetchImpl));
    await screen.findByText(/it stays as a draft that the inbound board does not list/);
    await userEvent.click(screen.getByRole('button', { name: 'Do not send it' }));

    expect(screen.queryByText(/it stays as a draft/)).toBeNull();
    expect(await screen.findByRole('combobox', { name: /Supplier/ })).toBeEnabled();
    expect(pathsOf(fetchImpl)).toEqual([savePath, submitPath]);
  });
});

describe('accessibility of the new expected receipt', () => {
  it.each(['light', 'dark'] as const)('#38 TC11 has no axe violations in %s', async (scheme) => {
    const { container } = render(
      <UiKitProvider timeZone="UTC" colorScheme={scheme}>
        <NewExpectedReceipt api={memoryApi()} onSaved={vi.fn()} onBack={vi.fn()} />
      </UiKitProvider>,
    );
    await chooseSupplier();
    await tickLine(wholeUnitLine);
    typeQuantity(wholeUnitLine, '12.5');

    const results = await axe.run(container, { resultTypes: ['violations'] });

    expect(results.violations).toEqual([]);
  });
});
