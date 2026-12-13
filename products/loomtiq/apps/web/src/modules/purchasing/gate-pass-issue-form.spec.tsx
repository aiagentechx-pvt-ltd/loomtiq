import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  gatePassErrors,
  type GatePassSheet as GatePassSheetData,
  type IssueGatePassInput,
} from '@loomtiq/contracts';
import {
  GatePassSheet,
  sampleGatePassSheet,
  type GatePassApi,
  type GatePassWriteResult,
} from '@loomtiq/purchasing/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

afterEach(cleanup);

const receiptId = '0199b2a0-7c31-7abc-8def-010000000001';
const issuedResult: GatePassWriteResult = {
  ok: true,
  result: {
    commandId: '0199b2a0-7c31-7abc-8def-000000000001',
    gatePassId: '0199b2a0-7c31-7abc-8def-120000000001',
    number: 'GP-00001',
    passCode: 'gp-0199b2a0-7c31-4abc-8def-000000000001',
  },
};

function apiOf(args: {
  sheets: GatePassSheetData[];
  issue: (command: IssueGatePassInput) => Promise<GatePassWriteResult>;
}) {
  const issueGatePass = vi.fn(args.issue);
  const gatePassSheet = vi.fn(() => {
    const sheet = args.sheets.length > 1 ? args.sheets.shift() : args.sheets[0];
    return Promise.resolve(sheet === undefined ? null : structuredClone(sheet));
  });
  const api: GatePassApi = {
    gatePassSheet,
    gatePassByCode: () => Promise.resolve(null),
    issueGatePass,
  };
  return { api, issueGatePass, gatePassSheet };
}

function renderSheet(api: GatePassApi, canIssue = true) {
  return render(
    <UiKitProvider timeZone="UTC">
      <GatePassSheet api={api} expectedReceiptId={receiptId} canIssue={canIssue} />
    </UiKitProvider>,
  );
}

function type(name: RegExp, value: string) {
  fireEvent.change(screen.getByRole('textbox', { name }), { target: { value } });
}

const noPass = sampleGatePassSheet(receiptId, { issued: false });

describe('gate pass issue form', () => {
  it('RCV-T14 TC1 sends one command, reuses its id on a retry after a network error, then shows the pass', async () => {
    const issue = vi
      .fn<(command: IssueGatePassInput) => Promise<GatePassWriteResult>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(issuedResult);
    const { api, issueGatePass, gatePassSheet } = apiOf({
      sheets: [noPass, sampleGatePassSheet(receiptId)],
      issue,
    });
    renderSheet(api);

    await screen.findByRole('button', { name: 'Issue gate pass' });
    type(/^Vehicle/, 'VEH-0001');
    type(/^Driver/, 'Driver One');
    fireEvent.click(screen.getByRole('button', { name: 'Issue gate pass' }));
    expect(
      await screen.findByText(
        'The gate pass could not be sent. Check the connection and press Issue again.',
      ),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Issue gate pass' }));

    expect(await screen.findByRole('article', { name: 'Gate pass GP-00001' })).toBeInTheDocument();
    expect(issueGatePass).toHaveBeenCalledTimes(2);
    const [first, second] = issueGatePass.mock.calls.map(([command]) => command);
    expect(second?.commandId).toBe(first?.commandId);
    expect(first).toMatchObject({
      expectedReceiptId: receiptId,
      vehicleRef: 'VEH-0001',
      driverName: 'Driver One',
      sealRef: null,
    });
    expect(first?.businessDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(gatePassSheet).toHaveBeenCalledTimes(2);
  });

  it('RCV-T14 TC1 pre-fills the vehicle from the expected receipt and sends the seal', async () => {
    const withVehicle = {
      ...noPass,
      expectedReceipt: { ...noPass.expectedReceipt, vehicleRef: 'VEH-0009' },
    };
    const { api, issueGatePass } = apiOf({
      sheets: [withVehicle],
      issue: () => Promise.resolve(issuedResult),
    });
    renderSheet(api);

    await screen.findByRole('button', { name: 'Issue gate pass' });
    expect(screen.getByRole('textbox', { name: /^Vehicle/ })).toHaveValue('VEH-0009');
    type(/^Driver/, 'Driver One');
    type(/^Seal/, 'SEAL-007');
    fireEvent.click(screen.getByRole('button', { name: 'Issue gate pass' }));

    await waitFor(() => {
      expect(issueGatePass).toHaveBeenCalledTimes(1);
    });
    expect(issueGatePass.mock.calls[0]?.[0]).toMatchObject({
      vehicleRef: 'VEH-0009',
      sealRef: 'SEAL-007',
    });
  });

  it('RCV-T14 TC2 shows inline errors for an empty driver and a 31-character vehicle and sends nothing', async () => {
    const { api, issueGatePass } = apiOf({
      sheets: [noPass],
      issue: () => Promise.resolve(issuedResult),
    });
    renderSheet(api);

    await screen.findByRole('button', { name: 'Issue gate pass' });
    type(/^Vehicle/, 'V'.repeat(31));
    fireEvent.click(screen.getByRole('button', { name: 'Issue gate pass' }));

    expect(await screen.findAllByText(/./, { selector: '.lq-field-error' })).toHaveLength(2);
    expect(issueGatePass).not.toHaveBeenCalled();
  });

  it.each([
    [
      'gate_pass_already_issued',
      gatePassErrors.gatePassAlreadyIssued,
      sampleGatePassSheet(receiptId),
    ],
    [
      'expected_receipt_not_submitted',
      gatePassErrors.expectedReceiptNotSubmitted,
      {
        ...noPass,
        expectedReceipt: { ...noPass.expectedReceipt, status: 'voided' as const },
      },
    ],
  ])(
    'RCV-T14 TC3 says %s in plain words and reloads the sheet',
    async (_code, refusal, reloaded) => {
      const { api, gatePassSheet } = apiOf({
        sheets: [noPass, reloaded],
        issue: () =>
          Promise.resolve({
            ok: false,
            failure: { code: refusal.code, message: refusal.message },
          }),
      });
      renderSheet(api);

      await screen.findByRole('button', { name: 'Issue gate pass' });
      type(/^Vehicle/, 'VEH-0001');
      type(/^Driver/, 'Driver One');
      fireEvent.click(screen.getByRole('button', { name: 'Issue gate pass' }));

      expect(await screen.findByText(refusal.message)).toBeInTheDocument();
      await waitFor(() => {
        expect(gatePassSheet).toHaveBeenCalledTimes(2);
      });
      expect(screen.queryByRole('button', { name: 'Issue gate pass' })).toBeNull();
    },
  );

  it('RCV-T14 TC3 replaces the form with a message when the expected receipt is not submitted', async () => {
    const draft = {
      ...noPass,
      expectedReceipt: { ...noPass.expectedReceipt, status: 'draft' as const },
    };
    renderSheet(apiOf({ sheets: [draft], issue: () => Promise.resolve(issuedResult) }).api);

    expect(
      await screen.findByText(
        'This expected receipt is not submitted yet, so no gate pass can be issued.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('RCV-T14 TC4 shows no form without the issue permission', async () => {
    const { api } = apiOf({ sheets: [noPass], issue: () => Promise.resolve(issuedResult) });
    renderSheet(api, false);

    expect(await screen.findByText('No gate pass yet')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Issue gate pass' })).toBeNull();
  });
});
