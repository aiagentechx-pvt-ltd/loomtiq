import { fireEvent, render, screen } from '@testing-library/react-native';
import type {
  ProductionOrder,
  ProductionOrderOutput,
  ProductionOrderPackingUse,
  StockLine,
} from '@loomtiq/contracts';
import { translate } from '@loomtiq/i18n';
import {
  ORDER_ID,
  brine,
  idOf,
  kilograms,
  order,
  scanOf,
  scanOrder,
  serverAnswers,
  storeStock,
  type Server,
} from '../dispense/dispense-test-kit';
import { inFieldApp, reply, scanCode, screenPropsFor } from '../testing/field-app-frame';
import { PackOutputScreen } from './pack-output-screen';
import { packingTask } from './packing-task';

// What the packing specs share: an order with two packed items, its lot, and the screen to render.

export const BULK_KEY = idOf('1c1');
export const PLACE_ID = idOf('1f1');
export const PLACE_PATH = 'Store/FG-01';
export const smallCan = { id: idOf('1e1'), code: 'FG-CAN-1', name: 'Can 1 kg' };
export const largeCan = { id: idOf('1e2'), code: 'FG-CAN-5', name: 'Can 5 kg' };
const bulkLot = { id: idOf('1d1'), code: 'BRINE-3' };

const packedOutput = (outputNo: number, item: typeof smallCan): ProductionOrderOutput => ({
  outputNo,
  role: 'packed',
  item,
  variant: null,
  expected: { value: '40', unit: 'H87' },
  reported: { value: '0', unit: 'H87' },
  yield: null,
});

const orderToPack: ProductionOrder = {
  ...order,
  status: 'in_progress',
  outputs: [packedOutput(2, smallCan), packedOutput(3, largeCan)],
};

export const bulkStock: StockLine = {
  ...storeStock,
  stockKeyId: BULK_KEY,
  item: brine,
  lot: { ...bulkLot, attributes: [] },
  onHand: kilograms('60'),
};

export const reported = (use: ProductionOrderPackingUse[]) => () =>
  reply({
    commandId: idOf('001'),
    orderId: ORDER_ID,
    status: 'in_progress',
    movementIds: [idOf('1f9')],
    inspectionRequestIds: [],
    packingUse: use,
  });

/** 42 kg went into pieces that should have taken 40 kg. */
export const comparedUse: ProductionOrderPackingUse = {
  kind: 'compared',
  bulkLot,
  expected: kilograms('40'),
  consumed: kilograms('42'),
  loss: kilograms('2'),
};
export const notComparableUse: ProductionOrderPackingUse = {
  kind: 'not_comparable',
  bulkLot,
  consumed: kilograms('42'),
  attributeKey: 'density',
};

const packingScans: Server['scans'] = {
  'BRINE-3': scanOf([
    { kind: 'lot', lotId: bulkLot.id, item: brine, code: bulkLot.code, originLotCode: null },
  ]),
  [PLACE_PATH]: scanOf([{ kind: 'location', locationId: PLACE_ID, path: PLACE_PATH }]),
};

export function packingServer(server: Server = {}) {
  packingTask.kept.clear();
  return serverAnswers({
    orders: [orderToPack],
    stock: [bulkStock],
    scans: packingScans,
    ...server,
  });
}

export async function renderPacking(locale?: string) {
  const props = screenPropsFor({ name: 'packOutput' }, 'online');
  const view = await render(inFieldApp(<PackOutputScreen {...props} />, locale));
  return { leave: () => view.unmount() };
}

export async function scanLotAndPlace() {
  await scanOrder();
  await scanCode('BRINE-3');
  await screen.findByText(translate('production.pack.from'));
  await scanCode(PLACE_PATH);
  await screen.findByText(translate('production.pack.to'));
}

export const piecesFields = (): ReturnType<typeof screen.queryAllByLabelText> =>
  screen.queryAllByLabelText(translate('production.pack.pieces'));

/** Types into the fields of one packed item: 0 is the first on the order. */
export async function enterPacked(
  index: number,
  { pieces, used }: Record<'pieces' | 'used', string>,
) {
  const fieldOf = (key: 'production.pack.pieces' | 'production.pack.used') => {
    const field = screen.getAllByLabelText(translate(key))[index];
    if (field === undefined) {
      throw new Error(`Packed item ${index} has no field ${key}.`);
    }
    return field;
  };
  await fireEvent.changeText(fieldOf('production.pack.pieces'), pieces);
  await fireEvent.changeText(fieldOf('production.pack.used'), used);
}

export const pressReport = () =>
  fireEvent.press(screen.getByRole('button', { name: translate('production.pack.confirm') }));
