// @vitest-environment jsdom
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import {
  closeRestErrors,
  purchasingCommandErrors,
  type CloseExpectedReceiptRestInput,
} from '@loomtiq/contracts';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { WriteErrorCode } from '@loomtiq/write/envelope';
import { CloseRestDialog, type CloseRestDialogProps } from './close-rest-dialog';
import type { CloseRestWriteResult } from './purchasing-read-api';
import { createPartReceivedSample } from './purchasing-receiving-sample';

// jsdom has no layout observer, which the kit's lists and multiline fields need.
class SilentResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal('ResizeObserver', SilentResizeObserver);

afterEach(cleanup);

const pieces = (value: string) => ({ value, unit: 'PCS' });
const SECOND_LINE = '0199b2a0-7c31-7abc-8def-010000000012';
const COMPLETE_LINE = '0199b2a0-7c31-7abc-8def-010000000013';
const CLOSE = 'Close the rest';

const sample = createPartReceivedSample();
const [firstLine] = sample.expectedReceipt.lines;
if (!firstLine) throw new Error('The sample has no line.');
/** Three lines of 86 that still expect 4, 2 and nothing. */
const expected = {
  ...sample.expectedReceipt,
  lines: [
    firstLine,
    {
      ...firstLine,
      lineId: SECOND_LINE,
      progress: { declared: pieces('86'), stillExpected: pieces('2') },
    },
    {
      ...firstLine,
      lineId: COMPLETE_LINE,
      progress: { declared: pieces('86'), stillExpected: pieces('0') },
    },
  ],
};
const firstReason = sample.restClosureReasons[0]?.label ?? '';

const refusal = ({ code, message }: { code: string; message: string }): CloseRestWriteResult => ({
  ok: false,
  failure: { code, message, fields: [] },
});

const accepted = (command: CloseExpectedReceiptRestInput): CloseRestWriteResult => ({
  ok: true,
  result: {
    commandId: command.commandId,
    expectedReceiptId: command.expectedReceiptId,
    version: command.expectedVersion + 1,
    status: 'received',
  },
});

async function openDialog(change: Partial<CloseRestDialogProps> = {}) {
  const closeExpectedReceiptRest = vi.fn((command: CloseExpectedReceiptRestInput) =>
    Promise.resolve(accepted(command)),
  );
  const expectedReceipt = vi.fn(() => Promise.resolve(expected));
  const onClosed = vi.fn();
  const onCancel = vi.fn();
  render(
    createElement(UiKitProvider, {
      timeZone: 'UTC',
      colorScheme: 'light',
      children: createElement(CloseRestDialog, {
        api: {
          closeExpectedReceiptRest,
          expectedReceipt,
          restClosureReasons: () => Promise.resolve({ rows: sample.restClosureReasons }),
        },
        expectedReceiptId: expected.id,
        reasons: sample.restClosureReasons,
        onClosed,
        onCancel,
        ...change,
      }),
    }),
  );
  await screen.findByRole('dialog', { name: `Close the rest of ${expected.number}` });
  return { closeExpectedReceiptRest, expectedReceipt, onClosed, onCancel };
}

const lineGroups = () => screen.getAllByRole('group').filter((group) => group.tagName === 'DIV');
const closeButton = () => screen.getByRole('button', { name: CLOSE });

async function choose(group: HTMLElement, selectName: string, optionLabel: string) {
  fireEvent.mouseDown(within(group).getByRole('combobox', { name: selectName }));
  const option = (await screen.findAllByTitle(optionLabel)).at(-1);
  if (!option) throw new Error(`No option titled ${optionLabel}.`);
  fireEvent.click(option);
}

async function fillEveryLine() {
  for (const group of lineGroups()) {
    await choose(group, 'Decision', 'Claim from supplier');
    await choose(group, 'Reason', firstReason);
  }
}

describe('the dialog that closes a rest', () => {
  it('#2118 TC1 lists only the lines that still expect something, with their quantities as text', async () => {
    await openDialog();

    const texts = lineGroups().map((group) => group.querySelector('p')?.textContent);
    expect(texts).toEqual([
      'Still expected: 4 PCS of 86 PCS declared, PO-0001',
      'Still expected: 2 PCS of 86 PCS declared, PO-0001',
    ]);
    expect(screen.queryByDisplayValue('4')).toBeNull();
  });

  it('#2118 TC2 can close only once every line has a decision and a reason', async () => {
    await openDialog();
    const [first, second] = lineGroups();
    if (!first || !second) throw new Error('The dialog does not show two lines.');
    expect(closeButton()).toHaveProperty('disabled', true);

    await choose(first, 'Decision', 'Allow (accept as is)');
    await choose(first, 'Reason', firstReason);
    expect(closeButton()).toHaveProperty('disabled', true);

    await choose(second, 'Decision', 'Claim from supplier');
    await choose(second, 'Reason', firstReason);
    expect(closeButton()).toHaveProperty('disabled', false);

    fireEvent.change(within(first).getByRole('textbox', { name: /^Note/ }), {
      target: { value: 'x'.repeat(501) },
    });
    expect(screen.queryByText('A note is at most 500 characters.')).not.toBeNull();
    expect(closeButton()).toHaveProperty('disabled', true);
  });

  it('#2118 TC3 TC6 sends all of the rest once and reports the new status', async () => {
    const { closeExpectedReceiptRest, onClosed } = await openDialog();
    await fillEveryLine();

    fireEvent.click(closeButton());

    await waitFor(() => expect(onClosed).toHaveBeenCalledWith('received'));
    const settled = {
      decision: 'claim',
      reasonCode: sample.restClosureReasons[0]?.code,
      note: null,
    };
    expect(closeExpectedReceiptRest.mock.calls).toEqual([
      [
        {
          commandId: expect.any(String) as string,
          expectedReceiptId: expected.id,
          expectedVersion: expected.version,
          lines: [
            { expectedReceiptLineId: firstLine.lineId, quantity: pieces('4'), ...settled },
            { expectedReceiptLineId: SECOND_LINE, quantity: pieces('2'), ...settled },
          ],
        },
      ],
    ]);
  });

  it('#2118 TC3 sends the same command again after a lost answer, and nothing can be changed meanwhile', async () => {
    const { closeExpectedReceiptRest, onClosed } = await openDialog();
    closeExpectedReceiptRest.mockRejectedValueOnce(new TypeError('The answer was lost.'));
    await fillEveryLine();

    fireEvent.click(closeButton());
    await screen.findByRole('alert');
    for (const select of screen.getAllByRole('combobox')) {
      expect(select).toHaveProperty('disabled', true);
    }
    // jsdom never ends the spinner's way out, so its name still stands before the words.
    fireEvent.click(screen.getByRole('button', { name: /Close the rest$/ }));

    await waitFor(() => expect(onClosed).toHaveBeenCalledTimes(1));
    const [lost, again] = closeExpectedReceiptRest.mock.calls;
    expect(again).toEqual(lost);
  });

  it.each([
    [
      purchasingCommandErrors.approvalRequired,
      /A second person with the approval right must close/,
    ],
    [
      purchasingCommandErrors.samePersonApproval,
      /saved or confirmed a part .* cannot close its rest/,
    ],
  ])('#2118 TC4 stays open and says who must close it after %o', async (error, words) => {
    const { closeExpectedReceiptRest, onClosed } = await openDialog();
    closeExpectedReceiptRest.mockResolvedValueOnce(refusal(error));
    await fillEveryLine();

    fireEvent.click(closeButton());

    expect(await screen.findByText(words)).not.toBeNull();
    expect(screen.queryByRole('button', { name: 'Reload' })).toBeNull();
    expect(onClosed).not.toHaveBeenCalled();
  });

  it.each([
    closeRestErrors.restDoesNotMatch,
    purchasingCommandErrors.nothingStillExpected,
    { code: WriteErrorCode.conflict, message: 'The record changed.' },
  ])('#2118 TC5 says the quantities changed and loads them again after %o', async (error) => {
    const { closeExpectedReceiptRest, expectedReceipt } = await openDialog();
    closeExpectedReceiptRest.mockResolvedValueOnce(refusal(error));
    await fillEveryLine();
    fireEvent.click(closeButton());
    await screen.findByText('What is still expected has changed since this was opened.');
    expectedReceipt.mockResolvedValue({ ...expected, lines: [firstLine] });

    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));

    await waitFor(() => expect(lineGroups()).toHaveLength(1));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('#2118 TC7 starts on the first decision, and Escape cancels', async () => {
    const { onCancel } = await openDialog();
    const [firstDecision] = screen.getAllByRole('combobox', { name: 'Decision' });
    if (!firstDecision) throw new Error('The dialog has no decision.');

    await waitFor(() => expect(document.activeElement).toBe(firstDecision));
    fireEvent.keyDown(firstDecision, { key: 'Escape', keyCode: 27 });

    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('#2118 TC7 cannot be cancelled while the closing is on its way', async () => {
    const { closeExpectedReceiptRest, onCancel } = await openDialog();
    closeExpectedReceiptRest.mockReturnValueOnce(new Promise(() => undefined));
    await fillEveryLine();

    fireEvent.click(closeButton());
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(onCancel).not.toHaveBeenCalled();
  });

  it('#2118 TC8 says that no reason is set up, and cannot close', async () => {
    await openDialog({ reasons: [] });

    expect(screen.queryByText(/^No reason to close a rest is set up/)).not.toBeNull();
    expect(closeButton()).toHaveProperty('disabled', true);
  });

  it('has no axe violations', async () => {
    await openDialog();

    const results = await axe.run(screen.getByRole('dialog'), { resultTypes: ['violations'] });

    expect(results.violations).toEqual([]);
  });
});
