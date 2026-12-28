import { act, fireEvent, render, screen } from '@testing-library/react-native';
import {
  inboundBoardQuerySchema,
  inventoryReadLimits,
  purchasingReadPaths,
  type InboundBoardRow,
} from '@loomtiq/contracts';
import { translate } from '@loomtiq/i18n';
import type { Reachability, SignInSession } from '@loomtiq/mobile-kit';
import { MobileUiProvider } from '@loomtiq/mobile-ui';
import { FieldApiProvider } from '../api/field-api-context';
import * as builtRoutes from '../navigation/built-routes';
import * as routes from '../navigation/routes';
import type { ScreenProps } from '../navigation/routes';
import { DeliveryPicker } from './delivery-picker';
import { ReceiveScreen } from './receive-screen';

const session: SignInSession = {
  signIn: jest.fn().mockResolvedValue(undefined),
  accessToken: jest.fn().mockResolvedValue('token'),
  signOut: jest.fn().mockResolvedValue({ signedOut: true, revokeFailed: false }),
};

const FIRST_RECEIPT_ID = '0190a3c4-0000-7000-8000-000000000101';
const SECOND_RECEIPT_ID = '0190a3c4-0000-7000-8000-000000000102';
const EXPECTED_RECEIPT_ID = '0190a3c4-0000-7000-8000-000000000103';
const SUPPLIER_ID = '0190a3c4-0000-7000-8000-000000000104';

const unloading = (overrides: Partial<InboundBoardRow>): InboundBoardRow => ({
  expectedReceiptId: EXPECTED_RECEIPT_ID,
  expectedReceiptNumber: 'ER-0001',
  goodsReceiptId: FIRST_RECEIPT_ID,
  goodsReceiptNumber: 'GR-0001',
  supplier: { id: SUPPLIER_ID, code: 'SUP-1', name: 'Acme Textiles' },
  expectedArrivalDate: '2026-12-21',
  supplierDocumentRef: 'INV-7781',
  vehicleRef: 'TN-09-1234',
  lineCount: 2,
  declaredUnitCount: 10,
  purchaseOrderNumbers: ['PO-1'],
  packageCounts: [],
  receivingStartedAt: '2026-12-21T04:00:00.000Z',
  arrivedAt: '2026-12-21T03:30:00.000Z',
  confirmedAt: null,
  discrepancyCount: 0,
  isLate: false,
  stage: 'unloading',
  stillExpectedLineCount: 0,
  stillExpectedPackageCount: 0,
  stillExpectedSince: null,
  ...overrides,
});

const firstDelivery = unloading({});
const secondDelivery = unloading({
  goodsReceiptId: SECOND_RECEIPT_ID,
  goodsReceiptNumber: 'GR-0002',
  supplierDocumentRef: 'INV-7790',
  vehicleRef: 'KA-01-9876',
  supplier: { id: SUPPLIER_ID, code: 'SUP-2', name: 'Bright Mills' },
});

function reply(status: number, body: unknown): Response {
  return { ok: status < 400, status, json: () => Promise.resolve({ ['data']: body }) } as Response;
}

const boardOf = (rows: readonly InboundBoardRow[], nextPageToken: string | null = null) =>
  reply(200, { rows, nextPageToken });

function heldAnswer() {
  let release: (response: Response) => void = () => undefined;
  const response = new Promise<Response>((resolve) => {
    release = resolve;
  });
  return { response, release };
}

const requestAddress = (call: number, fetchSpy: jest.SpyInstance) =>
  new URL(String(fetchSpy.mock.calls[call]?.[0]));

/** One report for every render, so the API client changes only when a test changes the session. */
const connectionReport = { callSucceeded: jest.fn(), callFailed: jest.fn() };

function picker(props: ScreenProps, signIn: SignInSession) {
  return (
    <MobileUiProvider>
      <FieldApiProvider
        session={signIn}
        settings={{ apiBaseUrl: 'http://localhost:3000' }}
        report={connectionReport}
      >
        <DeliveryPicker {...props} />
      </FieldApiProvider>
    </MobileUiProvider>
  );
}

function screenProps(connection: Reachability = 'online'): ScreenProps {
  return {
    route: { name: 'receive' },
    push: jest.fn(),
    back: jest.fn(),
    person: { employeeCode: 'E0042' },
    device: { deviceUnitCode: 'P03', deviceGateName: 'Main gate' },
    connection,
    onSignOut: jest.fn(),
  };
}

async function renderPicker(connection: Reachability = 'online') {
  const props = screenProps(connection);
  const view = await render(picker(props, session));
  return { props, view };
}

afterEach(() => jest.restoreAllMocks());

it('APP-FA08 TC1 two unloading deliveries show a card each and a tap opens Receive with the goods receipt', async () => {
  jest.spyOn(builtRoutes, 'isBuilt').mockReturnValue(true);
  jest.spyOn(globalThis, 'fetch').mockResolvedValue(boardOf([firstDelivery, secondDelivery]));
  const { props } = await renderPicker();
  expect(await screen.findByText('INV-7781')).toBeTruthy();
  expect(screen.getByText('TN-09-1234 · Acme Textiles')).toBeTruthy();
  expect(screen.getByText('INV-7790')).toBeTruthy();
  expect(screen.getByText('KA-01-9876 · Bright Mills')).toBeTruthy();
  await fireEvent.press(screen.getByText('INV-7790'));
  expect(props.push).toHaveBeenCalledWith({
    name: 'receiving',
    goodsReceiptId: SECOND_RECEIPT_ID,
  });
});

it('APP-FA08 TC1 the request asks for the unloading stage at the largest page the contract allows', async () => {
  const fetchSpy = jest.spyOn(globalThis, 'fetch').mockResolvedValue(boardOf([firstDelivery]));
  await renderPicker();
  expect(await screen.findByText('INV-7781')).toBeTruthy();
  const address = requestAddress(0, fetchSpy);
  expect(address.pathname).toBe(purchasingReadPaths.inboundBoard);
  expect(inboundBoardQuerySchema.parse(Object.fromEntries(address.searchParams))).toEqual({
    stage: 'unloading',
    pageSize: inventoryReadLimits.pageSizeMax,
  });
});

it('APP-FA08 TC1 a second page of deliveries is read and listed after the first', async () => {
  const fetchSpy = jest
    .spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(boardOf([firstDelivery], 'page-2'))
    .mockResolvedValueOnce(boardOf([secondDelivery]));
  await renderPicker();
  expect(await screen.findByText('INV-7790')).toBeTruthy();
  expect(screen.getByText('INV-7781')).toBeTruthy();
  expect(fetchSpy).toHaveBeenCalledTimes(2);
  const second = inboundBoardQuerySchema.parse(
    Object.fromEntries(requestAddress(1, fetchSpy).searchParams),
  );
  expect(second.pageToken).toBe('page-2');
  expect(second.stage).toBe('unloading');
});

it('APP-FA08 TC1 a delivery with no vehicle shows its supplier alone', async () => {
  jest.spyOn(globalThis, 'fetch').mockResolvedValue(boardOf([unloading({ vehicleRef: null })]));
  await renderPicker();
  expect(await screen.findByText('Acme Textiles')).toBeTruthy();
  expect(screen.getByText('INV-7781')).toBeTruthy();
});

it('APP-FA08 TC1 a delivery with no supplier document is named by its goods receipt number', async () => {
  jest
    .spyOn(globalThis, 'fetch')
    .mockResolvedValue(boardOf([unloading({ supplierDocumentRef: null })]));
  await renderPicker();
  expect(await screen.findByText('GR-0001')).toBeTruthy();
  expect(screen.getByText('TN-09-1234 · Acme Textiles')).toBeTruthy();
});

it('APP-FA08 TC1 until the receipt screen is built a delivery card says not built yet and opens nothing', async () => {
  jest.spyOn(builtRoutes, 'isBuilt').mockReturnValue(false);
  jest.spyOn(globalThis, 'fetch').mockResolvedValue(boardOf([firstDelivery]));
  const { props } = await renderPicker();
  expect(await screen.findByText('INV-7781')).toBeTruthy();
  expect(screen.getByText(translate('floor.off.notBuilt'))).toBeTruthy();
  await fireEvent.press(screen.getByText('INV-7781'));
  expect(props.push).not.toHaveBeenCalled();
});

it('APP-FA08 TC1 a delivery with no goods receipt yet says so and opens nothing', async () => {
  jest.spyOn(builtRoutes, 'isBuilt').mockReturnValue(true);
  jest
    .spyOn(globalThis, 'fetch')
    .mockResolvedValue(boardOf([unloading({ goodsReceiptId: null, goodsReceiptNumber: null })]));
  const { props } = await renderPicker();
  expect(await screen.findByText(translate('floor.receive.off.noReceipt'))).toBeTruthy();
  await fireEvent.press(screen.getByText('INV-7781'));
  expect(props.push).not.toHaveBeenCalled();
});

it('APP-FA08 TC2 no unloading delivery says nothing is being unloaded', async () => {
  jest.spyOn(globalThis, 'fetch').mockResolvedValue(boardOf([]));
  await renderPicker();
  expect(await screen.findByText(translate('floor.receive.empty'))).toBeTruthy();
});

it('APP-FA08 TC2 a refused read says the person may not see deliveries', async () => {
  jest.spyOn(globalThis, 'fetch').mockResolvedValue(reply(403, {}));
  await renderPicker();
  expect(await screen.findByText(translate('floor.receive.forbidden'))).toBeTruthy();
});

it('APP-FA08 TC2 an unreachable server says it needs the network', async () => {
  jest.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Network request failed'));
  await renderPicker();
  expect(await screen.findByText(translate('floor.off.needsNetwork'))).toBeTruthy();
});

it('APP-FA08 TC2 a reply that breaks the contract says the deliveries could not be loaded', async () => {
  jest.spyOn(globalThis, 'fetch').mockResolvedValue(reply(200, { rows: 'none' }));
  await renderPicker();
  expect(await screen.findByText(translate('floor.receive.failed'))).toBeTruthy();
});

it('APP-FA08 Try again on the failed card reads the deliveries again', async () => {
  const fetchSpy = jest
    .spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(reply(500, {}))
    .mockResolvedValueOnce(boardOf([firstDelivery]));
  await renderPicker();
  await fireEvent.press(await screen.findByText(translate('floor.receive.tryAgain')));
  expect(await screen.findByText('INV-7781')).toBeTruthy();
  expect(fetchSpy).toHaveBeenCalledTimes(2);
});

it('APP-FA08 Refresh on the list reads the deliveries again', async () => {
  const fetchSpy = jest
    .spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(boardOf([firstDelivery]))
    .mockResolvedValueOnce(boardOf([secondDelivery]));
  await renderPicker();
  expect(await screen.findByText('INV-7781')).toBeTruthy();
  await fireEvent.press(screen.getByText(translate('floor.receive.refresh')));
  expect(await screen.findByText('INV-7790')).toBeTruthy();
  expect(screen.queryByText('INV-7781')).toBeNull();
  expect(fetchSpy).toHaveBeenCalledTimes(2);
});

it('APP-FA08 Refresh on the empty state reads the deliveries again', async () => {
  jest
    .spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(boardOf([]))
    .mockResolvedValueOnce(boardOf([firstDelivery]));
  await renderPicker();
  await fireEvent.press(await screen.findByText(translate('floor.receive.refresh')));
  expect(await screen.findByText('INV-7781')).toBeTruthy();
});

it('APP-FA08 the deliveries are read again when the connection returns after a network failure', async () => {
  const fetchSpy = jest
    .spyOn(globalThis, 'fetch')
    .mockRejectedValueOnce(new TypeError('Network request failed'))
    .mockResolvedValueOnce(boardOf([firstDelivery]));
  const { props, view } = await renderPicker('offline');
  expect(await screen.findByText(translate('floor.off.needsNetwork'))).toBeTruthy();
  await view.rerender(picker({ ...props, connection: 'online' }, session));
  expect(await screen.findByText('INV-7781')).toBeTruthy();
  expect(fetchSpy).toHaveBeenCalledTimes(2);
});

it('APP-FA08 a failed read that is not a network failure is not repeated when the connection returns', async () => {
  const fetchSpy = jest.spyOn(globalThis, 'fetch').mockResolvedValue(reply(403, {}));
  const { props, view } = await renderPicker('offline');
  expect(await screen.findByText(translate('floor.receive.forbidden'))).toBeTruthy();
  await view.rerender(picker({ ...props, connection: 'online' }, session));
  expect(fetchSpy).toHaveBeenCalledTimes(1);
});

it('APP-FA08 a list that arrives after a newer read does not replace the newer list', async () => {
  const first = heldAnswer();
  const fetchSpy = jest
    .spyOn(globalThis, 'fetch')
    .mockReturnValueOnce(first.response)
    .mockResolvedValueOnce(boardOf([secondDelivery]));
  const { props, view } = await renderPicker();
  expect(screen.getByText(translate('floor.receive.loading'))).toBeTruthy();
  await view.rerender(picker(props, { ...session }));
  expect(await screen.findByText('INV-7790')).toBeTruthy();
  await act(async () => {
    first.release(boardOf([firstDelivery]));
    await first.response;
  });
  expect(fetchSpy).toHaveBeenCalledTimes(2);
  expect(screen.getByText('INV-7790')).toBeTruthy();
  expect(screen.queryByText('INV-7781')).toBeNull();
});

it('APP-FA08 a failure that arrives after a newer read does not replace the newer list', async () => {
  const first = heldAnswer();
  jest
    .spyOn(globalThis, 'fetch')
    .mockReturnValueOnce(first.response)
    .mockResolvedValueOnce(boardOf([secondDelivery]));
  const { props, view } = await renderPicker();
  await view.rerender(picker(props, { ...session }));
  expect(await screen.findByText('INV-7790')).toBeTruthy();
  await act(async () => {
    first.release(reply(500, {}));
    await first.response;
  });
  expect(screen.getByText('INV-7790')).toBeTruthy();
  expect(screen.queryByText(translate('floor.receive.failed'))).toBeNull();
});

it('APP-FA08 a gate.arrivals tap on an open picker is a new route, so the list is read again', async () => {
  const fetchSpy = jest.spyOn(globalThis, 'fetch').mockResolvedValue(boardOf([firstDelivery]));
  const { props, view } = await renderPicker();
  expect(await screen.findByText('INV-7781')).toBeTruthy();
  await view.rerender(picker({ ...props, route: { name: 'receive' } }, session));
  expect(await screen.findByText('INV-7781')).toBeTruthy();
  expect(fetchSpy).toHaveBeenCalledTimes(2);
});

it('APP-FA08 TC3 the receive route draws the picker and a receiving route draws the receive screen', () => {
  expect(routes.screenFor({ name: 'receive' })).toBe(DeliveryPicker);
  expect(routes.screenFor({ name: 'receiving', goodsReceiptId: FIRST_RECEIPT_ID })).toBe(
    ReceiveScreen,
  );
});
