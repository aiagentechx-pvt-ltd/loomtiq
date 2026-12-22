import { fireEvent, render, screen, within, type RenderResult } from '@testing-library/react';
import { vi } from 'vitest';
import type {
  MoveHandlingUnitsResult,
  PlaceResult,
  PutAwayQueueRow,
  PutAwaySuggestion,
} from '@loomtiq/contracts';
import {
  inventorySample,
  InventoryCommandFailure,
  MemoryInventoryReadApi,
  PutAwayScreen,
  type HandlingUnitApi,
  type InventoryCommandApi,
  type PlaceRuleApi,
  type PlaceFinder,
} from '@loomtiq/inventory/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

const firstStorageId = '0199b2a0-7c31-7abc-8def-770000000001';
export const storageLocations = [
  { value: firstStorageId, label: 'S-01' },
  { value: '0199b2a0-7c31-7abc-8def-770000000002', label: 'S-02' },
];
export const placeResult: PlaceResult = {
  commandId: '0199b2a0-7c31-7abc-8def-880000000001',
  movementId: '0199b2a0-7c31-7abc-8def-880000000002',
  lineIds: [],
  lines: [],
};
export const unitResult: MoveHandlingUnitsResult = {
  commandId: '0199b2a0-7c31-7abc-8def-880000000003',
  movementId: '0199b2a0-7c31-7abc-8def-880000000004',
  lineIds: [],
  lines: [],
};

const receivingPlace = {
  id: '0199b2a0-7c31-7abc-8def-770000000090',
  code: 'RCV-1',
  path: 'Receiving / RCV-1',
};
const sampleContent = {
  item: { id: '0199b2a0-7c31-7abc-8def-770000000091', code: 'ITEM-100', name: 'Packing film' },
  lot: { id: '0199b2a0-7c31-7abc-8def-770000000092', code: 'LOT-1' },
  quantity: { value: '24.000000', unit: 'MTR' },
};
const rowBase: Pick<
  PutAwayQueueRow,
  'bucket' | 'location' | 'contents' | 'contentsMore' | 'lastMovementAt'
> = {
  bucket: 'released',
  location: receivingPlace,
  contents: [sampleContent],
  contentsMore: 0,
  lastMovementAt: '2026-11-01T09:00:00.000Z',
};

export const unitRow: Extract<PutAwayQueueRow, { kind: 'handling_unit' }> = {
  ...rowBase,
  kind: 'handling_unit',
  rowKey: 'handling_unit:u1',
  handlingUnit: { id: '0199b2a0-7c31-7abc-8def-770000000093', code: 'PAL-1', typeKey: 'pallet' },
  unitCount: 2,
  contentsMore: 2,
};
export const looseRow: Extract<PutAwayQueueRow, { kind: 'stock_line' }> = {
  ...rowBase,
  kind: 'stock_line',
  rowKey: 'stock_line:k1',
  stockKeyId: '0199b2a0-7c31-7abc-8def-770000000094',
  contents: [
    {
      ...sampleContent,
      item: { ...sampleContent.item, code: 'ITEM-200', name: 'Corrugated board' },
      lot: null,
      quantity: { value: '7.500000', unit: 'PCE' },
    },
  ],
};
export const inspectionRow: PutAwayQueueRow = {
  ...looseRow,
  rowKey: 'stock_line:k2',
  bucket: 'to_inspection',
};
export const heldRow: PutAwayQueueRow = {
  ...unitRow,
  rowKey: 'handling_unit:u2',
  bucket: 'qc_hold',
};

function routeClosed() {
  return new InventoryCommandFailure({
    code: 'route_not_allowed',
    message: 'This route is closed.',
  });
}

/** A put-away the server refuses the first time and accepts after. */
export function refusedOnce() {
  return vi
    .fn<InventoryCommandApi['putAway']>()
    .mockRejectedValueOnce(routeClosed())
    .mockResolvedValueOnce(placeResult);
}

/** A read api whose queue can change between loads, as it does after a put-away. */
export function readApiOver(getRows: () => readonly PutAwayQueueRow[]) {
  const api = new MemoryInventoryReadApi();
  vi.spyOn(api, 'putAwayQueue').mockImplementation((query) =>
    new MemoryInventoryReadApi({ ...inventorySample, putAwayQueue: getRows() }).putAwayQueue(query),
  );
  return api;
}

/** A finder over the two sample places that keeps those whose code holds the search. */
export const findSamplePlaces: PlaceFinder = (search) =>
  Promise.resolve({
    rows: storageLocations.filter((place) => place.label.includes(search ?? '')),
    nextPageToken: null,
  });

interface ScreenSetup {
  api: MemoryInventoryReadApi;
  putAway: InventoryCommandApi['putAway'];
  putAwayUnits?: HandlingUnitApi['putAwayUnits'];
  canSave: boolean;
  findPlaces: PlaceFinder;
  placeRules?: Pick<PlaceRuleApi, 'suggest'>;
}

export function renderScreenWith({
  api,
  putAway,
  putAwayUnits,
  canSave,
  findPlaces,
  placeRules,
}: ScreenSetup): RenderResult {
  return render(
    <UiKitProvider timeZone="UTC">
      <PutAwayScreen
        api={api}
        commands={{ putAway }}
        {...(putAwayUnits === undefined ? {} : { unitCommands: { putAwayUnits } })}
        findPlaces={findPlaces}
        {...(placeRules === undefined ? {} : { placeRules })}
        canSave={canSave}
      />
    </UiKitProvider>,
  );
}

/** A suggestion for the sample pallet: the first sample place, with the reasons the server gives. */
export const palletSuggestion: PutAwaySuggestion = {
  handlingUnitId: unitRow.handlingUnit.id,
  place: {
    id: firstStorageId,
    code: 'S-01',
    path: 'Store / S-01',
    zoneKey: 'zone_a',
    used: 1,
    capacityUnits: 4,
    reasonKeys: ['zone_matches_status', 'has_room'],
  },
  noPlace: null,
};

export function renderScreen(
  api: MemoryInventoryReadApi,
  commands: Partial<Pick<ScreenSetup, 'putAway' | 'putAwayUnits'>> = {},
  canSave = true,
): RenderResult {
  return renderScreenWith({
    api,
    putAway: vi.fn(),
    putAwayUnits: vi.fn(),
    ...commands,
    canSave,
    findPlaces: findSamplePlaces,
  });
}

export async function putAwayTable() {
  return screen.findByRole('table', { name: 'Pallets waiting for put-away' });
}

function closestRow(element: HTMLElement): HTMLElement {
  const row = element.closest('tr');
  if (row === null) {
    throw new Error('The element is not in a table row.');
  }
  return row;
}

export function rowOf(table: HTMLElement, text: string): HTMLElement {
  return closestRow(within(table).getByText(text));
}

export function looseRowOf(table: HTMLElement): HTMLElement {
  return closestRow(within(table).getByRole('checkbox', { name: 'Select ITEM-200 — RCV-1' }));
}

export function cellTexts(row: HTMLElement): (string | null)[] {
  return within(row)
    .getAllByRole('cell')
    .map((cell) => cell.textContent);
}

/** The names the row checkboxes and the Change controls carry. */
export const palletName = 'PAL-1 RCV-1';
export const looseName = 'ITEM-200 — RCV-1';

/** Opens a row's picker with Change and chooses the place with that code. */
export async function changeTo(rowName: string, code: string) {
  fireEvent.click(screen.getByRole('button', { name: `Change the place of ${rowName}` }));
  fireEvent.mouseDown(
    await screen.findByRole('combobox', { name: `Storage location for ${rowName}` }),
  );
  fireEvent.click(await screen.findByTitle(code));
}

export function pick(rowName: string) {
  fireEvent.click(screen.getByRole('checkbox', { name: `Select ${rowName}` }));
}
