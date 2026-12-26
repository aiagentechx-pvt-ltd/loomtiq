import { fireEvent, render, screen } from '@testing-library/react-native';
import type {
  ProductionOrder,
  ProductionOrderLine,
  ScanReference,
  ScanResult,
  StockLine,
} from '@loomtiq/contracts';
import { translate } from '@loomtiq/i18n';
import type { Reachability } from '@loomtiq/mobile-kit';
import { resetCommandIds } from '../testing/device-mock';
import {
  answer,
  inFieldApp,
  lastOr,
  reply,
  scanCode,
  screenPropsFor,
  type Call,
} from '../testing/field-app-frame';
import { DispenseScreen } from './dispense-screen';
import { dispensingTask } from './dispensing-task';

// What the dispensing and packing specs share: an order and its stock on a fake server, and the screen to render.

export const idOf = (last: string) => `0190a3c4-0000-7000-8000-000000000${last}`;

export const BUSINESS_DATE = '2026-12-18';
export const NEXT_BUSINESS_DATE = '2026-12-19';
export const ORDER_NUMBER = 'PRO-00001';
export const ORDER_ID = idOf('a01');
export const LINE_ID = idOf('b01');
export const STORE_KEY = idOf('c01');
export const FLOOR_KEY = idOf('c02');
const LOT_ID = idOf('d01');

const salt = { id: idOf('e01'), code: 'RM-SALT', name: 'Salt' };
const water = { id: idOf('e02'), code: 'RM-WATER', name: 'Water' };
export const brine = { id: idOf('e03'), code: 'FG-BRINE', name: 'Brine' };
export const kilograms = (value: string) => ({ value, unit: 'KGM' });

export const saltLine: ProductionOrderLine = {
  lineId: LINE_ID,
  lineNo: 1,
  packedOutputNo: null,
  item: salt,
  variant: null,
  stage: null,
  extraReasonCode: null,
  linkAttributeKey: null,
  linkRule: null,
  exact: kilograms('20'),
  rounded: kilograms('20'),
  lowerLimit: kilograms('19'),
  upperLimit: kilograms('21'),
  deviations: [],
  dispensed: kilograms('5'),
  finished: null,
};
const waterLine: ProductionOrderLine = {
  ...saltLine,
  lineId: idOf('b02'),
  lineNo: 2,
  item: water,
};

export const order: ProductionOrder = {
  orderId: ORDER_ID,
  number: ORDER_NUMBER,
  item: brine,
  variant: null,
  quantity: kilograms('100'),
  status: 'released',
  neededBy: '2026-12-31',
  version: 2,
  productionPlace: { id: idOf('f01'), code: 'PRD-01' },
  recipeVersion: { recipeId: idOf('f02'), recipeVersionId: idOf('f03'), versionNumber: 1 },
  materialRequest: null,
  lines: [saltLine, waterLine],
  residue: null,
  outputs: [],
  packingUse: [],
  postings: [],
  history: [],
};

export const storeStock: StockLine = {
  stockKeyId: STORE_KEY,
  item: salt,
  variant: null,
  location: { id: idOf('f04'), code: 'STO-01', type: 'storage', path: 'Store/STO-01' },
  status: 'available',
  statusReason: null,
  stateKey: 'available',
  segment: null,
  onHand: kilograms('40.000000'),
  reserved: null,
  availableToPromise: null,
  lot: { id: LOT_ID, code: 'LOT-7', attributes: [] },
  handlingUnit: null,
  lastMovementAt: '2026-12-17T08:00:00.000Z',
};
export const floorStock: StockLine = {
  ...storeStock,
  stockKeyId: FLOOR_KEY,
  location: { id: idOf('f01'), code: 'PRD-01', type: 'production', path: 'Floor/PRD-01' },
  onHand: kilograms('3'),
};

const lotReference = (item: typeof salt, lotId = LOT_ID): ScanReference => ({
  kind: 'lot',
  lotId,
  item,
  code: 'LOT-7',
  originLotCode: null,
});

export const dateOf = (businessDate: string | null) => () =>
  reply({
    company: null,
    division: null,
    branch: null,
    employee: { code: 'E0042', name: 'Ravi' },
    lastSignInAt: null,
    businessDate,
  });

export const scanOf = (
  references: ScanReference[],
  gs1Elements: ScanResult['gs1Elements'] = null,
): Omit<ScanResult, 'scanned'> => ({ references, gs1Elements });

const UNIT_ID = idOf('d03');
/** What each label names on the fake server. */
export const knownScans: Record<string, Omit<ScanResult, 'scanned'>> = {
  'LOT-7': scanOf([lotReference(salt)]),
  'LOT-WEIGHED': scanOf([lotReference(salt)], [{ applicationIdentifier: '3102', value: '001250' }]),
  'LOT-OTHER': scanOf([lotReference({ ...salt, id: idOf('e09') }, idOf('d02'))]),
  'LOT-BRINE': scanOf([lotReference(brine)]),
  'DRUM-1': scanOf([
    { kind: 'handling_unit', handlingUnitId: UNIT_ID, code: 'DRUM-1', typeKey: 'drum' },
  ]),
};

const unitView = (contents: StockLine[]) => ({
  id: UNIT_ID,
  code: 'DRUM-1',
  typeKey: 'drum',
  parent: null,
  location: null,
  attributes: [],
  children: [],
  contents,
  nestedContents: [],
});

export const dispensedTo = (value: string) => () =>
  reply({
    commandId: idOf('001'),
    orderId: ORDER_ID,
    orderLineId: LINE_ID,
    status: 'in_progress',
    movementIds: [idOf('f09')],
    dispensed: kilograms(value),
  });

/** The server's refusal of a dispensing, with the sentence it gives the operator. */
export const refusedWith = (code: string, message: string) => () => answer(422, { code, message });

export interface Server {
  /** The order, one entry for each read of it; the last one repeats. */
  orders?: ProductionOrder[];
  stock?: StockLine[];
  /** What more labels name. */
  scans?: Record<string, Omit<ScanResult, 'scanned'>>;
  /** What each read of the branch date answers, in order; the last one repeats. */
  dates?: (() => Promise<Response>)[];
  /** What each POST answers, in order; the last one repeats. */
  posts?: (() => Promise<Response>)[];
  /** What a read of this path answers instead. */
  reads?: Record<string, () => Promise<Response>>;
}

function rowOf({ orderId, number, item, variant, quantity, status, neededBy }: ProductionOrder) {
  return { orderId, number, item, variant, quantity, status, neededBy };
}

/** The API the screen uses. Each test starts it, and the command ids count from one again. */
export function serverAnswers({
  orders = [order],
  stock = [storeStock],
  scans = {},
  dates = [dateOf(BUSINESS_DATE)],
  posts = [],
  reads = {},
}: Server = {}): Call[] {
  resetCommandIds();
  dispensingTask.kept.clear();
  const calls: Call[] = [];
  let orderReads = 0;
  let dateReads = 0;
  const readAnswer = ({ pathname, searchParams }: URL): Promise<Response> => {
    const first = orders[0] ?? order;
    switch (pathname) {
      case '/auth/context':
        dateReads += 1;
        return lastOr(dates, dateReads - 1)?.() ?? reply({});
      case '/v1/production/orders':
        return reply({
          rows: searchParams.get('number') === ORDER_NUMBER ? [rowOf(first)] : [],
          nextPageToken: null,
        });
      case `/v1/production/orders/${ORDER_ID}`:
        orderReads += 1;
        return reply(lastOr(orders, orderReads - 1));
      case '/v1/inventory/scan': {
        const scanned = searchParams.get('scanned') ?? '';
        return reply({ scanned, ...(scans[scanned] ?? knownScans[scanned] ?? scanOf([])) });
      }
      case '/v1/inventory/stock':
        return reply({ rows: stock, nextPageToken: null });
      case `/v1/inventory/handling-units/${UNIT_ID}`:
        return reply(unitView(stock));
      default:
        throw new Error(`The fake server has no answer for ${pathname}.`);
    }
  };
  globalThis.fetch = (input, init) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    calls.push({ url, method, body: typeof init?.body === 'string' ? init.body : undefined });
    if (method === 'POST') {
      const posted = calls.filter((call) => call.method === 'POST').length - 1;
      return lastOr(posts, posted)?.() ?? reply({});
    }
    const asked = new URL(url);
    return reads[asked.pathname]?.() ?? readAnswer(asked);
  };
  return calls;
}

const tree = (connection: Reachability, locale?: string) =>
  inFieldApp(<DispenseScreen {...screenPropsFor({ name: 'dispense' }, connection)} />, locale);

export async function renderDispense(connection: Reachability = 'online', locale?: string) {
  const view = await render(tree(connection, locale));
  return {
    setConnection: (next: Reachability) => view.rerender(tree(next, locale)),
    leave: () => view.unmount(),
    /** The screen goes, as with Back. The app and its sign-in stay. */
    back: () => view.rerender(inFieldApp(<></>)),
  };
}

export async function scanOrder() {
  await scanCode(ORDER_NUMBER);
  await screen.findByText(translate('production.dispense.order'));
}

/** Scans the order and the lot, and enters what the scale shows. */
export async function dispenseReady(quantity = '12.5') {
  await scanOrder();
  await scanCode('LOT-7');
  await screen.findByLabelText(translate('production.dispense.quantity'));
  await enterQuantity(quantity);
}

export const enterQuantity = (quantity: string) =>
  fireEvent.changeText(screen.getByLabelText(translate('production.dispense.quantity')), quantity);

const sendButton = () =>
  screen.getByRole('button', { name: translate('production.dispense.confirm') });

/** Why the send button is off, if it is. */
export const sendOffReason = (): string | undefined => sendButton().props.accessibilityHint;

export const pressSend = () => fireEvent.press(sendButton());
