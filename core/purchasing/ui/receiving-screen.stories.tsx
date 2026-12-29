import { useEffect, useState } from 'react';
import { shelfLifeErrors } from '@loomtiq/contracts';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { userEvent, within } from 'storybook/test';
import { newCommandId } from '@loomtiq/ui/form';
import { MemoryPurchasingApi } from './memory-purchasing-api';
import {
  createPurchasingReceivingSample,
  receivingSampleIds,
  receivingSampleLocations,
  receivingSamplePeople,
  receivingSampleReasons,
} from './purchasing-receiving-sample';
import { ReceivingScreen, type ReceivingScreenProps } from './receiving-screen';

/** Each render gets its own store, so a saved draft or a confirm never leaks into another story. */
function FreshReceivingScreen(props: Omit<ReceivingScreenProps, 'api'>) {
  const [api] = useState(
    () => new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id }),
  );
  return <ReceivingScreen api={api} {...props} />;
}

/** A delivery that has not been through the gate, so the Gate in step waits. */
function NoGateVisitReceivingScreen(props: Omit<ReceivingScreenProps, 'api'>) {
  const [api] = useState(() => {
    const sample = createPurchasingReceivingSample();
    sample.waitingStatus = null;
    return new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id, sample });
  });
  return <ReceivingScreen api={api} {...props} />;
}

/** The vehicle was held for 42 minutes before it was let in. */
function HeldVehicleReceivingScreen(props: Omit<ReceivingScreenProps, 'api'>) {
  const [api] = useState(() => {
    const sample = createPurchasingReceivingSample();
    if (sample.waitingStatus) {
      sample.waitingStatus.heldStop = {
        gateStopId: '0199b2a0-7c31-7abc-8def-310000000001',
        reasonCode: 'papers_missing',
        reasonLabel: 'Papers missing',
        stoppedAt: '2026-12-01T06:18:00.000Z',
        heldSeconds: 2520,
      };
    }
    return new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id, sample });
  });
  return <ReceivingScreen api={api} {...props} />;
}

/** The delivered item is tracked by lot. */
function LotTrackedReceivingScreen(props: Omit<ReceivingScreenProps, 'api'>) {
  const [api] = useState(() => {
    const sample = createPurchasingReceivingSample();
    sample.expectedReceipt.lines.forEach((line) => {
      line.trackedByLot = true;
    });
    return new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id, sample });
  });
  return <ReceivingScreen api={api} {...props} />;
}

/** The first confirm is refused because the lot has too little life left; the next one posts. */
function ShortLifeReceivingScreen(props: Omit<ReceivingScreenProps, 'api'>) {
  const [api] = useState(() => {
    const store = new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id });
    const post = store.confirmGoodsReceipt.bind(store);
    const { code, message } = shelfLifeErrors.receiptLifeTooShort;
    const detail = `${message} (LOT-001, 2027-01-04, 10 days left)`;
    store.confirmGoodsReceipt = (command) =>
      command.shortLifeConfirmedLineIds === undefined
        ? Promise.resolve({
            ok: false,
            failure: {
              code,
              message,
              fields: [{ field: 'lines.0.shortLifeConfirmed', message: detail }],
            },
          })
        : post(command);
    return store;
  });
  return <ReceivingScreen api={api} {...props} />;
}

const sampleLot = {
  lineId: null,
  purchaseOrderLineId: receivingSampleIds.purchaseOrderLine,
  toLocationId: receivingSampleIds.location,
  units: [],
  discrepancies: [],
};

/** Another client saved a draft that counts the order line in two lots. */
function TwoLotsReceivingScreen(props: Omit<ReceivingScreenProps, 'api'>) {
  const [api, setApi] = useState<MemoryPurchasingApi | null>(null);
  useEffect(() => {
    const store = new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id });
    void store
      .saveGoodsReceiptDraft({
        commandId: newCommandId(),
        supplierId: receivingSampleIds.supplier,
        expectedReceiptId: receivingSampleIds.expectedReceipt,
        deliveryNoteRef: null,
        vehicleRef: null,
        goodsReceiptId: null,
        expectedVersion: null,
        photoFileIds: [],
        lines: [
          {
            ...sampleLot,
            countedQuantity: { value: '50', unit: 'PCS' },
            lot: { code: 'LOT-A', attributes: [] },
          },
          {
            ...sampleLot,
            countedQuantity: { value: '44', unit: 'PCS' },
            lot: { code: 'LOT-B', attributes: [] },
          },
        ],
      })
      .then(() => setApi(store));
  }, []);
  return api && <ReceivingScreen api={api} {...props} />;
}

const meta = {
  title: 'Purchasing/Receiving screen',
  component: FreshReceivingScreen,
  args: {
    expectedReceiptId: receivingSampleIds.expectedReceipt,
    defaultLocationId: receivingSampleIds.location,
    locations: receivingSampleLocations,
    reasonOptions: receivingSampleReasons,
    canApprove: false,
    onConfirmed: () => undefined,
  },
} satisfies Meta<typeof FreshReceivingScreen>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A submitted expected receipt with one line, counted at its open quantity. */
export const Ready: Story = {};

/** An order line counted in two lots has a row for each; both show the difference of the order line. */
export const TwoLots: Story = {
  render: (args) => <TwoLotsReceivingScreen {...args} />,
};

/** The review of two lots: one shortage for the order line. */
export const TwoLotsInReview: Story = {
  render: (args) => <TwoLotsReceivingScreen {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Review & confirm GRN' }));
    await canvas.findByRole('button', { name: /^Add discrepancy/ });
  },
};

/** The Waiting section says how long the vehicle was held at the gate, and why. */
export const HeldAtGate: Story = {
  render: (args) => <HeldVehicleReceivingScreen {...args} />,
};

/** No gate visit: Gate in waits and the Waiting section is not shown. */
export const NoGateVisit: Story = {
  render: (args) => <NoGateVisitReceivingScreen {...args} />,
};

/** After Save draft the package weights section lists each package: within, under, over and not weighed. */
export const PackageWeights: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Save draft' }));
    await canvas.findByRole('table', { name: 'Packages' });
  },
};

/** A flagged package shows its reason and how many photos it has, beside "Flag issue". */
export const FlaggedPackage: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Save draft' }));
    await userEvent.click(await canvas.findByRole('button', { name: 'Flag issue on PKG-000002' }));
    const dialog = within(await within(document.body).findByRole('dialog'));
    await userEvent.click(dialog.getByRole('combobox', { name: 'Reason' }));
    await userEvent.click(await within(document.body).findByTitle('Torn'));
    await userEvent.upload(dialog.getByLabelText('Photos of the issue'), [
      new File(['side'], 'side.png', { type: 'image/png' }),
      new File(['top'], 'top.png', { type: 'image/png' }),
    ]);
    await userEvent.click(dialog.getByRole('button', { name: 'Flag issue' }));
    await canvas.findByText('2 photos');
  },
};

/** The stamp beside the title reads Not saved yet, then Saved with the time after Save draft. */
export const SavedStamp: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByText('Not saved yet');
    await userEvent.click(await canvas.findByRole('button', { name: 'Save draft' }));
    await canvas.findByText(/^Saved \d{2}:\d{2}$/);
  },
};

/** Start unloading adds the first row to Activity in the side column. */
export const UnloadingActivity: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Start unloading' }));
    await canvas.findByText('Unloading started');
  },
};

/** Unloading started: the vehicle tab counts the weighed packages, and a scan shows its result strip. */
export const UnloadingInProgress: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Start unloading' }));
    await canvas.findByRole('timer');
    await canvas.findByRole('table', { name: 'Packages' });
    await userEvent.type(
      await canvas.findByRole('textbox', { name: 'Scan a package label' }),
      'PKG-000002{Enter}',
    );
    await canvas.findByText('Package PKG-000002 · SUP-PKG-002');
  },
};

/** With a handler, Print package labels is a real button; without one it is turned off with its reason. */
export const PrintLabels: Story = {
  args: { onPrintLabels: () => undefined },
};

/** A count over the open quantity: the Over chip, Needs approval, and progress stops at 100. */
export const LineOverCount: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const counted = await canvas.findByRole('textbox', { name: 'Counted, line 1, ITEM-001' });
    await userEvent.clear(counted);
    await userEvent.type(counted, '120.000');
    await canvas.findByText('Over');
    await canvas.findByText('Needs approval');
  },
};

/** Show declared units lists them under the line's row. */
export const LineDeclaredUnits: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Show declared units' }));
    await canvas.findByText('Carton 1: 100 PCS');
  },
};

/** Add discrepancy opens the form for the line. */
export const Discrepancy: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Add discrepancy' }));
  },
};

/** Review & confirm GRN saves the draft and opens the review page, with the steps and its buttons. */
export const Review: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Review & confirm GRN' }));
    await canvas.findByRole('heading', { name: /^Review & confirm — / });
    await canvas.findByRole('button', { name: 'Confirm GRN' });
  },
};

/** The review with a note typed for the whole delivery; it is saved with the draft. */
export const ReviewNote: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Review & confirm GRN' }));
    await userEvent.type(await canvas.findByLabelText(/^Note/), 'Two cartons were wet outside.');
    await userEvent.click(canvas.getByRole('button', { name: 'Save draft' }));
  },
};

/** The review when a system is connected: its row shows what failed and what waits at the branch. */
export const ReviewWithPostings: Story = {
  args: { postings: { kind: 'ready', backlog: { failed: 1, pending: 4 } } },
  play: Review.play,
};

/** The review's five tiles after four are counted short: expected, received, short with its percent, mismatch and damaged. */
export const ReviewTiles: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(await canvas.findByLabelText(/^Counted/), '{Control>}a{/Control}96');
    await userEvent.click(await canvas.findByRole('button', { name: 'Review & confirm GRN' }));
    await canvas.findByText('Quantity mismatch');
    await canvas.findByText('−4.0% (tol. 5%)');
  },
};

/** A line counted ten percent over: the review shows the approval trail, with the confirm waiting for an approver. */
export const ReviewNeedsApproval: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(await canvas.findByLabelText(/^Counted/), '{Control>}a{/Control}110');
    await userEvent.click(await canvas.findByRole('button', { name: 'Review & confirm GRN' }));
    await canvas.findByText(/^Submitted by /);
  },
};

/** Four short with no discrepancy recorded, then one recorded: the decision table shows the count row, then the discrepancy with its decision. */
export const ReviewDecisions: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(await canvas.findByLabelText(/^Counted/), '{Control>}a{/Control}96');
    await userEvent.click(await canvas.findByRole('button', { name: 'Review & confirm GRN' }));
    await userEvent.click(await canvas.findByRole('button', { name: /^Add discrepancy, / }));
    const dialog = within(await within(document.body).findByRole('dialog'));
    await userEvent.type(dialog.getByLabelText(/^Quantity/), '4');
    await userEvent.click(dialog.getByRole('button', { name: 'Add' }));
    await userEvent.click(await canvas.findByRole('button', { name: 'Review & confirm GRN' }));
    await canvas.findByRole('combobox', { name: /^Decision, / });
  },
};

/** A shortage decided "Keep open": the rest of the delivery stays expected, and no second person is needed. */
export const ReviewKeepOpen: Story = {
  play: async (context) => {
    await ReviewDecisions.play?.(context);
    const canvas = within(context.canvasElement);
    await userEvent.click(canvas.getByRole('combobox', { name: /^Decision, / }));
    await userEvent.click(await within(document.body).findByTitle('Keep open (still expected)'));
    await userEvent.click(canvas.getByRole('button', { name: 'Save draft' }));
  },
};

/** Partial GRN keeps every shortage open, and the effects say what stays expected. */
export const ReviewPartial: Story = {
  play: async (context) => {
    await ReviewDecisions.play?.(context);
    const canvas = within(context.canvasElement);
    await userEvent.click(canvas.getByRole('radio', { name: 'Partial GRN' }));
    await canvas.findByText(/stays expected on the expected receipt/);
  },
};

/** A flagged package is a finding on the review: its reason, its photos and "No decision needed". */
export const ReviewFlaggedPackage: Story = {
  play: async (context) => {
    await FlaggedPackage.play?.(context);
    const canvas = within(context.canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Review & confirm GRN' }));
    await canvas.findByText('Flagged: Torn');
  },
};

/** The item is tracked by lot, so its line asks for the lot's dates. Here it would expire before it was made. */
export const LineLotDates: Story = {
  render: (args) => <LotTrackedReceivingScreen {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(await canvas.findByLabelText('Manufacture date'), '2026-12-20{Enter}');
    await userEvent.type(await canvas.findByLabelText('Expiry date'), '2026-12-19{Enter}');
  },
};

/** A lot with little life left: the confirm names its line and asks to accept it. */
export const ReviewShortLife: Story = {
  render: (args) => <ShortLifeReceivingScreen {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Review & confirm GRN' }));
    await userEvent.click(await canvas.findByRole('button', { name: 'Confirm GRN' }));
    await canvas.findByRole('button', { name: 'Confirm short life' });
  },
};

/** Confirm GRN posts the receipt: the review shows its number and offers no editing. */
export const ReviewConfirmed: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Review & confirm GRN' }));
    await userEvent.click(await canvas.findByRole('button', { name: 'Confirm GRN' }));
    await canvas.findByText(/^Confirmed as /);
  },
};

/** After the review's Confirm GRN, Back to receiving shows the receiving page for the confirmed receipt. */
export const Confirmed: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Review & confirm GRN' }));
    await userEvent.click(await canvas.findByRole('button', { name: 'Confirm GRN' }));
    await canvas.findByText(/^Confirmed as /);
    await userEvent.click(await canvas.findByRole('button', { name: 'Back to receiving' }));
  },
};
