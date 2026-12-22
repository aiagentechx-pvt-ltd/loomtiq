import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StockLine } from '@loomtiq/contracts';
import {
  DispatchForm,
  GateOutScreen,
  httpShippingApi,
  MemoryShippingApi,
  shippingSampleIds,
} from '@loomtiq/shipping/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';
import {
  bodyOf,
  busyGateway,
  expiredSignIn,
  type FetchStub,
  unknownWords,
} from '../lost-answer-fixtures';

afterEach(cleanup);

const gateOutSuccess = () =>
  Response.json({
    ['data']: {
      commandId: '0199b2a0-7c31-7abc-8def-000000000099',
      dispatchId: shippingSampleIds.readyDispatch,
      shipMovementIds: [shippingSampleIds.shipMovement],
      shippedAt: '2026-12-01T09:00:00.000Z',
    },
  });

const createSuccess = () =>
  Response.json({
    ['data']: {
      commandId: '0199b2a0-7c31-7abc-8def-000000000098',
      dispatchId: shippingSampleIds.readyDispatch,
      number: 'DSP-00001',
      passNumber: 'GP-00001',
      passCode: 'dp-0199b2a0-7c31-4abc-8def-000000000001',
    },
  });

const refusal = (code: string) => Response.json({ code, message: 'Refused.' }, { status: 422 });

/** The answers that do not judge a command: each leaves its id and body to be sent again. */
const lostAnswers: readonly (readonly [string, () => Promise<Response>])[] = [
  ['a gateway timeout', () => Promise.resolve(busyGateway())],
  ['a 500 with no code', () => Promise.resolve(Response.json({}, { status: 500 }))],
  ['a network error', () => Promise.reject(new TypeError('Failed to fetch'))],
];

function stubFetch(...answers: (() => Promise<Response>)[]): FetchStub {
  const fetchImpl: FetchStub = vi.fn<typeof fetch>();
  for (const answer of answers) {
    fetchImpl.mockImplementationOnce(answer);
  }
  return fetchImpl;
}

function showGateOut(fetchImpl: FetchStub) {
  const memory = new MemoryShippingApi({ withSampleDispatches: true });
  render(
    <UiKitProvider timeZone="UTC" colorScheme="light">
      <GateOutScreen
        api={{
          lookupDispatch: (code) => memory.lookupDispatch(code),
          gateOut: httpShippingApi(fetchImpl).gateOut,
        }}
      />
    </UiKitProvider>,
  );
}

async function scanReady() {
  await userEvent.type(
    screen.getByRole('textbox', { name: /Scan the gate pass/ }),
    'GP-00001{Enter}',
  );
}

const confirm = async () =>
  userEvent.click(await screen.findByRole('button', { name: /Confirm gate-out/ }));

describe('gate-out lost answers', () => {
  it.each(lostAnswers)(
    'FGD-T13 TC4 after %s the next press sends the identical command, and the scan box is locked',
    async (_name, lost) => {
      const fetchImpl = stubFetch(lost, () => Promise.resolve(gateOutSuccess()));
      showGateOut(fetchImpl);
      await scanReady();

      await confirm();
      await screen.findByText(unknownWords);
      expect(
        screen.getByRole('textbox', { name: /Scan the gate pass/ }).hasAttribute('disabled'),
      ).toBe(true);
      await confirm();

      expect(await screen.findByText(/^Shipped at /)).toBeTruthy();
      expect(bodyOf(fetchImpl, 1)).toEqual(bodyOf(fetchImpl, 0));
    },
  );

  it('FGD-T13 TC4 a sign-in that ended after a lost answer still keeps the command', async () => {
    const fetchImpl = stubFetch(
      () => Promise.resolve(busyGateway()),
      () => Promise.resolve(expiredSignIn()),
      () => Promise.resolve(gateOutSuccess()),
    );
    showGateOut(fetchImpl);
    await scanReady();

    await confirm();
    await screen.findByText(unknownWords);
    await confirm();
    await screen.findByText(/Your sign-in has ended/);
    await confirm();

    expect(await screen.findByText(/^Shipped at /)).toBeTruthy();
    expect(bodyOf(fetchImpl, 1)).toEqual(bodyOf(fetchImpl, 0));
    expect(bodyOf(fetchImpl, 2)).toEqual(bodyOf(fetchImpl, 0));
  });

  it('FGD-T13 TC4 a coded refusal lets the command go, so the next press has a new id', async () => {
    const fetchImpl = stubFetch(
      () => Promise.resolve(refusal('dispatch_place_counting')),
      () => Promise.resolve(gateOutSuccess()),
    );
    showGateOut(fetchImpl);
    await scanReady();

    await confirm();
    await screen.findByText(/A stock count has frozen the place/);
    await confirm();

    expect(await screen.findByText(/^Shipped at /)).toBeTruthy();
    expect(bodyOf(fetchImpl, 1).commandId).not.toBe(bodyOf(fetchImpl, 0).commandId);
  });
});

const stockLine: StockLine = {
  stockKeyId: '0199b2a0-7c31-7abc-8def-630000000001',
  item: { id: '0199b2a0-7c31-7abc-8def-640000000001', code: 'item_1', name: 'Item 1' },
  variant: null,
  location: {
    id: '0199b2a0-7c31-7abc-8def-600000000001',
    code: 'FG-01',
    type: 'storage',
    path: 'FG-01',
  },
  status: 'available',
  statusReason: null,
  stateKey: 'available',
  segment: null,
  onHand: { value: '100.000000', unit: 'H87' },
  reserved: null,
  availableToPromise: { value: '100.000000', unit: 'H87' },
  lot: null,
  handlingUnit: null,
  lastMovementAt: '2026-12-01T06:00:00.000Z',
};

async function showFilledForm(fetchImpl: FetchStub) {
  render(
    <UiKitProvider timeZone="UTC" colorScheme="light">
      <DispatchForm
        api={{ createDispatch: httpShippingApi(fetchImpl).createDispatch }}
        loadPlaces={() =>
          Promise.resolve([
            {
              id: stockLine.location.id,
              code: 'FG-01',
              name: 'Finished goods',
              type: 'storage',
              path: 'FG-01',
            },
          ])
        }
        loadStock={() => Promise.resolve([stockLine])}
        findUnit={() => Promise.resolve(null)}
        loadUnit={() => Promise.reject(new Error('no unit'))}
        timeZone="UTC"
        onCreated={vi.fn()}
      />
    </UiKitProvider>,
  );
  await userEvent.type(screen.getByRole('textbox', { name: 'Customer' }), 'First Customer');
  await userEvent.type(screen.getByRole('textbox', { name: 'Customer reference' }), 'CO-1001');
  await userEvent.type(screen.getByRole('textbox', { name: 'Vehicle' }), 'TRK-7781');
  await userEvent.type(screen.getByRole('textbox', { name: 'Driver' }), 'Rahul K');
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Finished goods place' }));
  fireEvent.click(await screen.findByTitle('FG-01 Finished goods'));
  await userEvent.type(
    await screen.findByRole('textbox', { name: 'Quantity to take of item_1' }),
    '10',
  );
}

const create = async () =>
  userEvent.click(await screen.findByRole('button', { name: /Create dispatch$/ }));

describe('dispatch form lost answers', () => {
  it.each(lostAnswers)(
    'FGD-T11 TC6 after %s the next press sends the identical command',
    async (_name, lost) => {
      const fetchImpl = stubFetch(lost, () => Promise.resolve(createSuccess()));
      await showFilledForm(fetchImpl);

      await create();
      await screen.findByText(unknownWords);
      await create();

      await vi.waitFor(() => {
        expect(fetchImpl).toHaveBeenCalledTimes(2);
      });
      expect(bodyOf(fetchImpl, 1)).toEqual(bodyOf(fetchImpl, 0));
    },
  );

  it('FGD-T11 TC6 a sign-in that ended after a lost answer still keeps the command', async () => {
    const fetchImpl = stubFetch(
      () => Promise.resolve(busyGateway()),
      () => Promise.resolve(expiredSignIn()),
      () => Promise.resolve(createSuccess()),
    );
    await showFilledForm(fetchImpl);

    await create();
    await screen.findByText(unknownWords);
    await create();
    await screen.findByText(/Your sign-in has ended/);
    await create();

    await vi.waitFor(() => {
      expect(fetchImpl).toHaveBeenCalledTimes(3);
    });
    expect(bodyOf(fetchImpl, 2)).toEqual(bodyOf(fetchImpl, 0));
  });

  it('FGD-T11 TC6 a coded refusal lets the command go, so the next press has a new id', async () => {
    const fetchImpl = stubFetch(
      () => Promise.resolve(refusal('stock_on_other_dispatches')),
      () => Promise.resolve(createSuccess()),
    );
    await showFilledForm(fetchImpl);

    await create();
    await screen.findByText('Refused.');
    await create();

    await vi.waitFor(() => {
      expect(fetchImpl).toHaveBeenCalledTimes(2);
    });
    expect(bodyOf(fetchImpl, 1).commandId).not.toBe(bodyOf(fetchImpl, 0).commandId);
  });
});
