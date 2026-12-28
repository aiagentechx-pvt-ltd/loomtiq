import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { userEvent, within } from 'storybook/test';
import { CloseRestDialog, type CloseRestDialogProps } from './close-rest-dialog';
import { MemoryPurchasingApi } from './memory-purchasing-api';
import {
  createPartReceivedSample,
  receivingSampleIds,
  receivingSamplePeople,
} from './purchasing-receiving-sample';

/** Each render gets its own store, so a closing never leaks into another story. */
function FreshCloseRestDialog(props: Omit<CloseRestDialogProps, 'api'>) {
  const [api] = useState(
    () =>
      new MemoryPurchasingApi({
        currentUserId: receivingSamplePeople.counter.id,
        sample: createPartReceivedSample(),
      }),
  );
  return <CloseRestDialog api={api} {...props} />;
}

const meta = {
  title: 'Purchasing/Close rest dialog',
  component: FreshCloseRestDialog,
  args: {
    expectedReceiptId: receivingSampleIds.expectedReceipt,
    reasons: createPartReceivedSample().restClosureReasons,
    onClosed: () => undefined,
    onCancel: () => undefined,
  },
} satisfies Meta<typeof FreshCloseRestDialog>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Of 86 declared pieces 4 are still expected. Nothing is chosen, so the rest cannot be closed yet. */
export const Ready: Story = {};

/** The line has a decision and a reason: "Close the rest" is on. */
export const Filled: Story = {
  play: async () => {
    const page = within(document.body);
    await userEvent.click(await page.findByRole('combobox', { name: 'Decision' }));
    await userEvent.click(await page.findByTitle('Claim from supplier'));
    await userEvent.click(page.getByRole('combobox', { name: 'Reason' }));
    await userEvent.click(await page.findByTitle(/will not/));
  },
};

/** The edition has no reason to close a rest: the dialog says so. */
export const NoReasons: Story = { args: { reasons: [] } };
