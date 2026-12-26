import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { inventoryCommandLimits, receivedUnitErrors } from '@loomtiq/contracts';
import { translate } from '@loomtiq/i18n';
import { scanRefused } from '@loomtiq/mobile-ui';
import {
  COMMAND_ID_V7,
  answer,
  bodyOf,
  held,
  networkFailure,
  postsTo,
  reply,
  scanCode,
} from '../testing/field-app-frame';
import {
  BUSINESS_DATE,
  workingContext,
  CLOSE_PATH,
  RECEIPT_ID,
  UNITS_PATH,
  packagesOf,
  palletOf,
  palletTypes,
  press,
  receiptReply,
  renderReceive,
  runningUnloading,
  serverAnswers,
  stateOf,
  twoPalletTypes,
  unitsReply,
  type Server,
} from './receive-test-kit';

// A refused scan's vibration is looked at, not felt.
jest.mock('@loomtiq/mobile-ui', () => {
  const kit = jest.requireActual<typeof import('@loomtiq/mobile-ui')>('@loomtiq/mobile-ui');
  return { ...kit, scanRefused: jest.fn() };
});
jest.mock('@loomtiq/mobile-kit/device', () => jest.requireActual('../testing/device-mock'));

beforeEach(() => jest.mocked(scanRefused).mockClear());

const FIRST_PACKAGE = packagesOf().rows[0];
const SECOND_PACKAGE = packagesOf().rows[1];

/** The server's answer to a scan: the pallet now holds `unitCount` units. */
const recordedWith = (unitCount: number) => () =>
  reply({
    commandId: '0190a3c4-0000-7000-8000-000000000001',
    goodsReceiptId: RECEIPT_ID,
    packageId: FIRST_PACKAGE?.packageId,
    unitId: '0190a3c4-0000-7000-8000-0000000c0001',
    code: 'R-0001',
    pallet: { code: 'PAL-1', typeKey: 'pallet', unitCount },
  });
const recorded = recordedWith(1);

const closedPallet = (palletCode: string, unitCount: number) => () =>
  reply({
    commandId: '0190a3c4-0000-7000-8000-000000000001',
    goodsReceiptId: RECEIPT_ID,
    palletCode,
    unitCount,
  });

const refused = (code: string, message: string) => () =>
  answer(422, { code, message, fields: [{ field: 'pallet', message }] });

/** The server saved an earlier send with this id. */
const alreadySaved = () => answer(409, { code: 'idempotency_conflict', message: 'Used already.' });

/** A receipt of 74 rolls, a pack whose pallet holds rolls, and whatever else the case sets. */
function recordingServer(server: Partial<Server> = {}) {
  return serverAnswers({
    receipts: [receiptReply(runningUnloading)],
    types: () => reply(palletTypes),
    ...server,
  });
}

/** Opens the screen and takes up the pallet with this label (a new one, or one the receipt has). */
async function renderWithPallet(label = 'PAL-1') {
  const view = await renderReceive();
  await screen.findByText('74 / 120');
  await waitFor(() => expect(screen.getByText(translate('floor.receive.scanPallet'))).toBeTruthy());
  await scanCode(label);
  await screen.findByText(translate('floor.receive.takeAnother'));
  return view;
}

/** The line of the scan's card that says which pallet a package went on. */
const onPallet = (code = 'R-0001') =>
  translate('floor.receive.toPallet', { code, pallet: 'PAL-1' });
/** The pallet row once a pallet is in hand. */
const inHandText = (code: string) => translate('floor.receive.currentPalletIs', { code });

const reasonOf = (key: Parameters<typeof translate>[0]) =>
  screen.queryAllByText(translate(key), { includeHiddenElements: true })[0];

it('APP-FA10 TC1 a declared package scanned with a pallet in hand is recorded once on it, and the counts go up', async () => {
  const calls = recordingServer({
    receipts: [receiptReply(runningUnloading, 74), receiptReply(runningUnloading, 75)],
    units: [unitsReply([], []), unitsReply([], [palletOf('PAL-1', 1)])],
    posts: [recorded],
  });
  await renderWithPallet();
  await scanCode('R-0001');
  expect(await screen.findByText(onPallet())).toBeTruthy();
  expect(await screen.findByText('75 / 120')).toBeTruthy();
  expect(
    await screen.findByText(translate('floor.receive.palletCount', { count: 1 })),
  ).toBeTruthy();
  const posts = postsTo(calls);
  expect(posts).toHaveLength(1);
  expect(posts[0]?.url).toContain(UNITS_PATH);
  expect(bodyOf(posts[0])).toMatchObject({
    goodsReceiptId: RECEIPT_ID,
    packageId: FIRST_PACKAGE?.packageId,
    pallet: { code: 'PAL-1', typeKey: 'pallet' },
    businessDate: BUSINESS_DATE,
    attributes: [],
  });
  expect(String(bodyOf(posts[0])['commandId'])).toMatch(COMMAND_ID_V7);
  expect(screen.getByText(inHandText('PAL-1'))).toBeTruthy();
});

it('APP-FA10 TC1 a second scan of the same package makes a new command only after the first was answered', async () => {
  const calls = recordingServer({
    posts: [recorded, refused('package_already_received', 'Already.')],
  });
  await renderWithPallet();
  await scanCode('R-0001');
  await screen.findByText(onPallet());
  await scanCode('R-0001');
  expect(await screen.findByText('Already.')).toBeTruthy();
  const [first, second] = postsTo(calls).map(bodyOf);
  expect(second?.['commandId']).not.toBe(first?.['commandId']);
});

it('#1077 TC7 a scan that was already saved says so, and the next scan is a new command', async () => {
  const calls = recordingServer({ posts: [networkFailure, alreadySaved, recorded] });
  await renderWithPallet();
  await scanCode('R-0001');
  await press('floor.receive.sendAgain');
  expect(await screen.findByText(translate('floor.send.alreadySaved'))).toBeTruthy();
  expect(postsTo(calls)).toHaveLength(2);
  expect(screen.getByText(inHandText('PAL-1'))).toBeTruthy();

  await scanCode('R-0002');
  await waitFor(() => expect(postsTo(calls)).toHaveLength(3));
  const [first, , third] = postsTo(calls).map(bodyOf);
  expect(third?.['commandId']).not.toBe(first?.['commandId']);
});

it('#1077 TC7 a pallet whose close was already saved is put down', async () => {
  const calls = recordingServer({
    units: [unitsReply([], [palletOf('PAL-1', 3)])],
    posts: [alreadySaved],
  });
  await renderReceive();
  await waitFor(() => expect(reasonOf('floor.receive.scanPallet')).toBeTruthy());
  await scanCode('PAL-1');
  await screen.findByText(translate('floor.receive.palletCount', { count: 3 }));
  await press('floor.receive.closePallet');
  await press('floor.receive.closeYes');

  expect(await screen.findByText(translate('floor.send.alreadySaved'))).toBeTruthy();
  expect(screen.queryByText(inHandText('PAL-1'))).toBeNull();
  expect(postsTo(calls)).toHaveLength(1);
});

it('APP-FA10 TC2 a package scanned with no pallet in hand is not recorded and a pallet label is asked for', async () => {
  const calls = recordingServer();
  await renderReceive();
  await screen.findByText('74 / 120');
  await waitFor(() => expect(reasonOf('floor.receive.scanPallet')).toBeTruthy());
  await scanCode('R-0001');
  expect(await screen.findByText(translate('floor.receive.palletNeeded'))).toBeTruthy();
  expect(screen.getByText('R-0001')).toBeTruthy();
  expect(postsTo(calls)).toHaveLength(0);
  expect(scanRefused).toHaveBeenCalledTimes(1);
  await scanCode('PAL-7');
  expect(await screen.findByText(inHandText('PAL-7'))).toBeTruthy();
  expect(postsTo(calls)).toHaveLength(0);
});

it('APP-FA10 TC2 an open pallet of the receipt is taken up again by its label, with its own type and count', async () => {
  recordingServer({
    types: () => reply(twoPalletTypes),
    units: [unitsReply([], [palletOf('PAL-2', 3, { typeKey: 'crate' })])],
  });
  await renderReceive();
  await screen.findByText('74 / 120');
  await waitFor(() => expect(reasonOf('floor.receive.scanPallet')).toBeTruthy());
  await scanCode('pal-2');
  expect(
    await screen.findByText(translate('floor.receive.palletCount', { count: 3 })),
  ).toBeTruthy();
  expect(screen.getByText(inHandText('PAL-2'))).toBeTruthy();
  expect(
    screen.queryByText(translate('floor.receive.pickPalletType', { code: 'pal-2' })),
  ).toBeNull();
});

it('APP-FA10 TC2 a pack with several pallet types asks once for the type of a new pallet', async () => {
  const calls = recordingServer({ types: () => reply(twoPalletTypes), posts: [recorded] });
  await renderReceive();
  await screen.findByText('74 / 120');
  await waitFor(() => expect(reasonOf('floor.receive.scanPallet')).toBeTruthy());
  await scanCode('PAL-1');
  expect(
    await screen.findByText(translate('floor.receive.pickPalletType', { code: 'PAL-1' })),
  ).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Crate' }));
  await screen.findByText(translate('floor.receive.takeAnother'));
  await scanCode('R-0001');
  await screen.findByText(onPallet());
  expect(bodyOf(postsTo(calls)[0])).toMatchObject({ pallet: { code: 'PAL-1', typeKey: 'crate' } });
  expect(
    screen.queryByText(translate('floor.receive.pickPalletType', { code: 'PAL-1' })),
  ).toBeNull();
});

it('APP-FA10 TC3 a scan while the one before is being sent is refused with its reason and nothing more is sent', async () => {
  const slow = held();
  const calls = recordingServer({ posts: [slow.answer] });
  await renderWithPallet();
  await scanCode('R-0001');
  await waitFor(() => expect(postsTo(calls)).toHaveLength(1));
  await scanCode('R-0002');
  expect(await screen.findByText(translate('floor.receive.off.sending'))).toBeTruthy();
  expect(scanRefused).toHaveBeenCalledTimes(1);
  expect(postsTo(calls)).toHaveLength(1);
  slow.release(recorded());
  expect(await screen.findByText(onPallet())).toBeTruthy();
  expect(postsTo(calls)).toHaveLength(1);
});

describe('an outcome that is not known', () => {
  const failing500 = () => answer(500, { code: 'failed', message: 'No.' });
  const brokenReply = () => reply({ unexpected: true });
  it.each([
    ['a lost connection', networkFailure],
    ['a 500', failing500],
    ['a reply that breaks the contract', brokenReply],
  ] as const)(
    'APP-FA10 TC4 after %s the retry sends the same body, and another package waits',
    async (_name, failure) => {
      const calls = recordingServer({ posts: [failure, recorded] });
      await renderWithPallet();
      await scanCode('R-0001');
      expect(await screen.findByText(translate('floor.receive.record.unknown'))).toBeTruthy();
      expect(scanRefused).toHaveBeenCalledTimes(1);
      await scanCode('R-0002');
      expect(await screen.findByText(translate('floor.receive.locked'))).toBeTruthy();
      expect(postsTo(calls)).toHaveLength(1);
      await press('floor.receive.sendAgain');
      expect(await screen.findByText(onPallet())).toBeTruthy();
      const [first, second] = postsTo(calls).map(bodyOf);
      expect(postsTo(calls)).toHaveLength(2);
      expect(second).toEqual(first);
      expect(second?.['packageId']).toBe(FIRST_PACKAGE?.packageId);
      expect(second?.['packageId']).not.toBe(SECOND_PACKAGE?.packageId);
    },
  );

  it('APP-FA10 TC4 while a scan has no answer Close pallet is off, and Send again sends the same record once', async () => {
    const calls = recordingServer({
      units: [unitsReply([], [palletOf('PAL-1', 2)])],
      posts: [networkFailure, recorded],
    });
    await renderWithPallet();
    await scanCode('R-0001');
    await screen.findByText(translate('floor.receive.record.unknown'));
    expect(stateOf('floor.receive.closePallet')).toMatchObject({ disabled: true });
    expect(reasonOf('floor.receive.locked')).toBeTruthy();
    await press('floor.receive.closePallet');
    await press('floor.receive.sendAgain');
    await screen.findByText(onPallet());
    const posts = postsTo(calls);
    expect(posts).toHaveLength(2);
    expect(posts.every((post) => post.url.includes(UNITS_PATH))).toBe(true);
    expect(bodyOf(posts[1])).toEqual(bodyOf(posts[0]));
  });

  it.each([401, 403])(
    'APP-FA10 a %i on the first send gives the refused vibration',
    async (status) => {
      recordingServer({ posts: [() => answer(status, { code: 'x', message: 'No.' })] });
      await renderWithPallet();
      await scanCode('R-0001');
      await waitFor(() => expect(scanRefused).toHaveBeenCalledTimes(1));
    },
  );

  it('APP-FA10 TC4 a 401 or a 403 on the retry does not free the scan', async () => {
    const calls = recordingServer({
      posts: [
        networkFailure,
        () => answer(401, { code: 'x', message: 'No.' }),
        () => answer(403, { code: 'x', message: 'No.' }),
        recorded,
      ],
    });
    await renderWithPallet();
    await scanCode('R-0001');
    await screen.findByText(translate('floor.receive.record.unknown'));
    await press('floor.receive.sendAgain');
    await screen.findByText(translate('floor.receive.action.signedOut'));
    await press('floor.receive.sendAgain');
    await screen.findByText(translate('floor.receive.record.forbidden'));
    await scanCode('R-0002');
    expect(await screen.findByText(translate('floor.receive.locked'))).toBeTruthy();
    await press('floor.receive.sendAgain');
    await screen.findByText(onPallet());
    const bodies = postsTo(calls).map(bodyOf);
    expect(bodies).toHaveLength(4);
    expect(new Set(bodies.map((body) => JSON.stringify(body))).size).toBe(1);
  });
});

describe('a refusal of the server', () => {
  it.each([
    ['package_already_received', receivedUnitErrors.packageAlreadyReceived.message],
    ['pallet_type_differs', receivedUnitErrors.palletTypeDiffers.message],
    ['pallet_code_is_a_package', receivedUnitErrors.palletCodeIsAPackage.message],
    ['received_units_limit_reached', receivedUnitErrors.receivedUnitsLimitReached.message],
  ] as const)(
    'APP-FA10 TC5 %s shows its sentence and the pallet in hand stays',
    async (code, message) => {
      const calls = recordingServer({ posts: [refused(code, message)] });
      await renderWithPallet();
      await scanCode('R-0001');
      expect(await screen.findByText(message)).toBeTruthy();
      expect(scanRefused).toHaveBeenCalledTimes(1);
      expect(screen.getByText(translate('floor.receive.takeAnother'))).toBeTruthy();
      expect(screen.getByText(inHandText('PAL-1'))).toBeTruthy();
      expect(postsTo(calls)).toHaveLength(1);
      await scanCode('R-0002');
      await waitFor(() => expect(postsTo(calls)).toHaveLength(2));
    },
  );

  it('APP-FA10 TC5 a receipt that is no longer a draft shows the server sentence', async () => {
    const message = 'The goods receipt is already confirmed.';
    const calls = recordingServer({
      posts: [
        () =>
          answer(400, {
            code: 'WRITE-001',
            message: 'The request is not valid.',
            fields: [{ field: 'goodsReceiptId', message }],
          }),
      ],
    });
    await renderWithPallet();
    await scanCode('R-0001');
    expect(await screen.findByText(message)).toBeTruthy();
    expect(screen.getByText(inHandText('PAL-1'))).toBeTruthy();
    expect(postsTo(calls)).toHaveLength(1);
  });

  it('APP-FA10 TC5 a closed pallet shows its sentence and is put down', async () => {
    recordingServer({
      posts: [refused('pallet_closed', receivedUnitErrors.palletClosed.message)],
    });
    await renderWithPallet();
    await scanCode('R-0001');
    expect(await screen.findByText(receivedUnitErrors.palletClosed.message)).toBeTruthy();
    expect(screen.queryByText(translate('floor.receive.takeAnother'))).toBeNull();
    expect(screen.getByText(translate('floor.receive.scanPallet'))).toBeTruthy();
  });

  it('APP-FA10 TC5 a package whose type the pallet may not hold is refused before anything is sent', async () => {
    const cartonFirst = packagesOf(3).rows.map((row, index) =>
      index === 0 ? { ...row, typeKey: 'carton' } : row,
    );
    const calls = recordingServer({
      types: () => reply(twoPalletTypes),
      packages: () => reply({ ...packagesOf(3), rows: cartonFirst }),
    });
    await renderReceive();
    await waitFor(() => expect(reasonOf('floor.receive.scanPallet')).toBeTruthy());
    await scanCode('PAL-1');
    await screen.findByText(translate('floor.receive.pickPalletType', { code: 'PAL-1' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Crate' }));
    await screen.findByText(translate('floor.receive.takeAnother'));
    await scanCode('R-0001');
    expect(
      await screen.findByText(
        translate('floor.receive.typeNotHeld', { type: 'Cartons', pallet: 'PAL-1' }),
      ),
    ).toBeTruthy();
    expect(scanRefused).toHaveBeenCalledTimes(1);
    expect(postsTo(calls)).toHaveLength(0);
  });
});

it('APP-FA10 TC6 Close pallet asks first, then sends one close, and the next package asks for a pallet', async () => {
  const calls = recordingServer({
    units: [unitsReply([], [palletOf('PAL-1', 3)])],
    posts: [closedPallet('PAL-1', 3)],
  });
  await renderReceive();
  await screen.findByText('74 / 120');
  await waitFor(() => expect(reasonOf('floor.receive.scanPallet')).toBeTruthy());
  await scanCode('PAL-1');
  await screen.findByText(translate('floor.receive.palletCount', { count: 3 }));
  await press('floor.receive.closePallet');
  expect(
    await screen.findByText(translate('floor.receive.closeAsk', { pallet: 'PAL-1', count: 3 })),
  ).toBeTruthy();
  expect(postsTo(calls)).toHaveLength(0);
  await press('floor.receive.closeYes');
  expect(
    await screen.findByText(translate('floor.receive.palletClosed', { pallet: 'PAL-1', count: 3 })),
  ).toBeTruthy();
  const posts = postsTo(calls);
  expect(posts).toHaveLength(1);
  expect(posts[0]?.url).toContain(CLOSE_PATH);
  expect(bodyOf(posts[0])).toMatchObject({
    goodsReceiptId: RECEIPT_ID,
    palletCode: 'PAL-1',
    businessDate: BUSINESS_DATE,
  });
  await scanCode('R-0001');
  expect(await screen.findByText(translate('floor.receive.palletNeeded'))).toBeTruthy();
  expect(postsTo(calls)).toHaveLength(1);
});

it('APP-FA10 TC6 a pallet with no unit on it cannot be closed, and with no pallet there is nothing to close', async () => {
  recordingServer();
  await renderReceive();
  await screen.findByText('74 / 120');
  await waitFor(() => expect(reasonOf('floor.receive.scanPallet')).toBeTruthy());
  expect(stateOf('floor.receive.closePallet')).toMatchObject({ disabled: true });
  expect(reasonOf('floor.receive.off.noPalletInHand')).toBeTruthy();
  await scanCode('PAL-9');
  await screen.findByText(translate('floor.receive.takeAnother'));
  expect(stateOf('floor.receive.closePallet')).toMatchObject({ disabled: true });
  expect(reasonOf('floor.receive.off.palletEmpty')).toBeTruthy();
});

it('APP-FA10 TC7 a receipt with units on two pallets shows its counts and has no pallet in hand until one is scanned', async () => {
  recordingServer({
    receipts: [receiptReply(runningUnloading, 5)],
    units: [
      unitsReply(
        [],
        [palletOf('PAL-1', 2), palletOf('PAL-2', 3, { closedAt: '2026-12-21T09:30:00.000Z' })],
      ),
    ],
  });
  await renderReceive();
  expect(await screen.findByText('5 / 120')).toBeTruthy();
  await waitFor(() => expect(reasonOf('floor.receive.scanPallet')).toBeTruthy());
  expect(screen.queryByText(translate('floor.receive.takeAnother'))).toBeNull();
  await scanCode('PAL-2');
  expect(await screen.findByText(receivedUnitErrors.palletClosed.message)).toBeTruthy();
  expect(screen.queryByText(translate('floor.receive.takeAnother'))).toBeNull();
  await scanCode('PAL-1');
  expect(
    await screen.findByText(translate('floor.receive.palletCount', { count: 2 })),
  ).toBeTruthy();
});

describe('with recording off', () => {
  it.each([
    ['the pack does not say what its types hold,', {}, 'floor.receive.off.hostSilent'],
    [
      'the branch date is not set,',
      {
        types: () => reply(palletTypes),
        context: [
          () =>
            reply({
              company: null,
              division: null,
              branch: null,
              employee: { code: 'E', name: 'R' },
              lastSignInAt: null,
              businessDate: null,
            }),
        ],
      },
      'floor.receive.off.noBranchDate',
    ],
  ] as const)(
    'APP-FA10 when %s its reason shows and a scan only finds the package',
    async (_name, server, reason) => {
      const calls = serverAnswers({ receipts: [receiptReply(runningUnloading)], ...server });
      await renderReceive();
      await screen.findByText('74 / 120');
      await waitFor(() => expect(reasonOf(reason)).toBeTruthy());
      await scanCode('R-0001');
      expect(await screen.findByText('R-0001')).toBeTruthy();
      expect(postsTo(calls)).toHaveLength(0);
    },
  );
});

describe('a scan while an earlier send is not settled', () => {
  it('APP-FA10 TC4 a send with no answer that turns the app offline still holds the next scan', async () => {
    const calls = recordingServer({ posts: [networkFailure, recorded] });
    const view = await renderWithPallet();
    await scanCode('R-0001');
    await screen.findByText(translate('floor.receive.record.unknown'));
    await view.setConnection('offline');
    jest.mocked(scanRefused).mockClear();
    await scanCode('R-0002');
    expect(await screen.findByText(translate('floor.receive.locked'))).toBeTruthy();
    expect(scanRefused).toHaveBeenCalledTimes(1);
    expect(postsTo(calls)).toHaveLength(1);
  });

  it('APP-FA10 with a pallet in hand and the device offline a package scan is refused with the reason', async () => {
    const calls = recordingServer({ posts: [recorded] });
    const view = await renderWithPallet();
    await view.setConnection('offline');
    jest.mocked(scanRefused).mockClear();
    await scanCode('R-0001');
    await waitFor(() => expect(scanRefused).toHaveBeenCalledTimes(1));
    expect(screen.queryAllByText(translate('floor.off.needsNetwork')).length).toBeGreaterThan(0);
    expect(postsTo(calls)).toHaveLength(0);
  });

  it('APP-FA10 with a pallet in hand and the branch date failing to read again a package scan is refused', async () => {
    const calls = recordingServer({
      posts: [recorded],
      context: [() => reply(workingContext), () => reply(workingContext), networkFailure],
    });
    await renderWithPallet();
    await scanCode('R-0001');
    await screen.findByText(onPallet());
    await waitFor(() => expect(reasonOf('floor.receive.off.dateFailed')).toBeTruthy());
    jest.mocked(scanRefused).mockClear();
    await scanCode('R-0002');
    await waitFor(() => expect(scanRefused).toHaveBeenCalledTimes(1));
    expect(postsTo(calls)).toHaveLength(1);
  });

  it.each([
    ['a refusal', refused('package_already_received', 'Already.'), 'Already.'],
    ['a success', recorded, undefined],
  ] as const)(
    'APP-FA10 TC3 the refused second scan does not hide the first send ending in %s',
    async (_name, ending, sentence) => {
      const slow = held();
      recordingServer({ posts: [slow.answer] });
      await renderWithPallet();
      await scanCode('R-0001');
      await scanCode('R-0002');
      await screen.findByText(translate('floor.receive.off.sending'));
      slow.release(ending());
      if (sentence !== undefined) expect(await screen.findByText(sentence)).toBeTruthy();
      else expect(await screen.findByText(onPallet())).toBeTruthy();
      await waitFor(() =>
        expect(screen.queryByText(translate('floor.receive.off.sending'))).toBeNull(),
      );
    },
  );
});

describe('the pallet in hand and its question', () => {
  it('APP-FA10 taking up an open pallet clears the question about the type of a new one', async () => {
    recordingServer({
      types: () => reply(twoPalletTypes),
      units: [unitsReply([], [palletOf('PAL-2', 3)])],
    });
    await renderReceive();
    await waitFor(() => expect(reasonOf('floor.receive.scanPallet')).toBeTruthy());
    await scanCode('PAL-1');
    await screen.findByText(translate('floor.receive.pickPalletType', { code: 'PAL-1' }));
    await scanCode('PAL-2');
    expect(await screen.findByText(inHandText('PAL-2'))).toBeTruthy();
    expect(
      screen.queryByText(translate('floor.receive.pickPalletType', { code: 'PAL-1' })),
    ).toBeNull();
  });

  it('APP-FA10 a pallet label longer than the contract allows is refused when scanned', async () => {
    recordingServer();
    await renderReceive();
    await waitFor(() => expect(reasonOf('floor.receive.scanPallet')).toBeTruthy());
    const label = 'P'.repeat(inventoryCommandLimits.referenceLength + 1);
    await scanCode(label);
    expect(
      await screen.findByText(translate('floor.receive.palletLabelInvalid', { code: label })),
    ).toBeTruthy();
    expect(scanRefused).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(translate('floor.receive.takeAnother'))).toBeNull();
  });

  it('APP-FA10 the close question goes when closing is no longer allowed', async () => {
    recordingServer({ units: [unitsReply([], [palletOf('PAL-1', 3)])] });
    const view = await renderReceive();
    await waitFor(() => expect(reasonOf('floor.receive.scanPallet')).toBeTruthy());
    await scanCode('PAL-1');
    await screen.findByText(translate('floor.receive.palletCount', { count: 3 }));
    await press('floor.receive.closePallet');
    await screen.findByText(translate('floor.receive.closeAsk', { pallet: 'PAL-1', count: 3 }));
    await view.setConnection('offline');
    expect(
      screen.queryByText(translate('floor.receive.closeAsk', { pallet: 'PAL-1', count: 3 })),
    ).toBeNull();
  });

  it('APP-FA10 TC5 pallet_already_closed puts the pallet down', async () => {
    recordingServer({
      posts: [refused('pallet_already_closed', receivedUnitErrors.palletAlreadyClosed.message)],
    });
    await renderWithPallet();
    await scanCode('R-0001');
    expect(await screen.findByText(receivedUnitErrors.palletAlreadyClosed.message)).toBeTruthy();
    expect(screen.queryByText(translate('floor.receive.takeAnother'))).toBeNull();
  });

  it('APP-FA10 the count the server returned shows until a newer read arrives', async () => {
    const slow = held();
    recordingServer({
      units: [unitsReply([], []), slow.answer],
      posts: [recordedWith(5)],
    });
    await renderWithPallet();
    await scanCode('R-0001');
    expect(
      await screen.findByText(translate('floor.receive.palletCount', { count: 5 })),
    ).toBeTruthy();
    slow.release(unitsReply([], [palletOf('PAL-1', 6)])());
    expect(
      await screen.findByText(translate('floor.receive.palletCount', { count: 6 })),
    ).toBeTruthy();
  });
});

describe('what a re-read failing after a scan says', () => {
  const rereadFails = { receipts: [receiptReply(runningUnloading), networkFailure] };
  it('APP-FA10 a refused scan is not called saved, also after one that was', async () => {
    recordingServer({
      receipts: [receiptReply(runningUnloading), receiptReply(runningUnloading), networkFailure],
      posts: [recorded, refused('package_already_received', 'Already.')],
    });
    await renderWithPallet();
    await scanCode('R-0001');
    await screen.findByText(onPallet());
    await scanCode('R-0002');
    expect(await screen.findByText(translate('floor.receive.rereadFailed'))).toBeTruthy();
    expect(screen.queryByText(translate('floor.receive.rereadFailed.saved'))).toBeNull();
  });

  it('APP-FA10 a recorded scan is called saved', async () => {
    recordingServer({ ...rereadFails, posts: [recorded] });
    await renderWithPallet();
    await scanCode('R-0001');
    expect(await screen.findByText(translate('floor.receive.rereadFailed.saved'))).toBeTruthy();
  });
});

describe('what the first reads failing say', () => {
  const failing500 = () => answer(500, { code: 'failed', message: 'No.' });
  it('APP-FA10 units that cannot be read offer Try again', async () => {
    recordingServer({ units: [failing500, unitsReply([], [])] });
    await renderReceive();
    await waitFor(() => expect(reasonOf('floor.receive.off.unitsUnread')).toBeTruthy());
    await press('floor.receive.tryAgain');
    await waitFor(() => expect(reasonOf('floor.receive.scanPallet')).toBeTruthy());
  });

  it('APP-FA10 package types that cannot be read say so and offer Try again', async () => {
    let reads = 0;
    recordingServer({
      types: () => {
        reads += 1;
        return reads === 1 ? failing500() : reply(palletTypes);
      },
    });
    await renderReceive();
    await waitFor(() => expect(reasonOf('floor.receive.off.typesFailed')).toBeTruthy());
    expect(reasonOf('floor.receive.off.hostSilent')).toBeUndefined();
    await press('floor.receive.tryAgain');
    await waitFor(() => expect(reasonOf('floor.receive.scanPallet')).toBeTruthy());
  });

  it('APP-FA10 package types still being read say so, not that the pack says nothing', async () => {
    const slow = held();
    recordingServer({ types: slow.answer });
    await renderReceive();
    await waitFor(() => expect(reasonOf('floor.receive.off.typesLoading')).toBeTruthy());
    expect(reasonOf('floor.receive.off.hostSilent')).toBeUndefined();
    slow.release(reply(palletTypes));
    await waitFor(() => expect(reasonOf('floor.receive.scanPallet')).toBeTruthy());
  });
});
