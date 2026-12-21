import type { ScanReference, ScanResult } from '@loomtiq/contracts';
import { routeForScan } from './scan-route';

const unit: ScanReference = {
  kind: 'handling_unit',
  handlingUnitId: 'hu-1',
  code: 'HU-7',
  typeKey: 'pallet',
};
const lot: ScanReference = {
  kind: 'lot',
  lotId: 'lot-1',
  item: { id: 'item-1', code: 'FAB', name: 'Fabric' },
  code: 'B1',
  originLotCode: null,
};
const variant: ScanReference = {
  kind: 'variant',
  item: { id: 'item-1', code: 'FAB', name: 'Fabric' },
  variantId: 'var-1',
  gtin: '09506000134352',
};
const place: ScanReference = { kind: 'location', locationId: 'loc-1', path: 'WH1/A/01' };

const scanOf = (...references: ScanReference[]): ScanResult => ({
  scanned: 'x',
  gs1Elements: null,
  references,
});

it('APP-FA04 TC3 one handling unit opens the lookup with its id', () => {
  expect(routeForScan(scanOf(unit))).toEqual({
    kind: 'open',
    route: { name: 'lookup', handlingUnitId: 'hu-1', code: 'HU-7' },
  });
});

it.each([
  [
    'lot',
    lot,
    {
      name: 'lookup',
      lotId: 'lot-1',
      code: 'B1',
      item: { id: 'item-1', code: 'FAB', name: 'Fabric' },
    },
  ],
  [
    'variant',
    variant,
    {
      name: 'lookup',
      variantId: 'var-1',
      code: '09506000134352',
      item: { id: 'item-1', code: 'FAB', name: 'Fabric' },
    },
  ],
  ['place', place, { name: 'lookup', locationId: 'loc-1', code: 'WH1/A/01' }],
])('APP-FA04 TC3 one %s opens the lookup with its id', (_kind, reference, route) => {
  expect(routeForScan(scanOf(reference))).toEqual({ kind: 'open', route });
});

it('APP-FA04 TC4 no reference is a refusal', () => {
  expect(routeForScan(scanOf())).toEqual({ kind: 'none' });
});

it('APP-FA04 several references become a pick list with each one shown by its code', () => {
  expect(routeForScan(scanOf(variant, lot, place))).toEqual({
    kind: 'pick',
    matches: [
      {
        code: '09506000134352',
        route: {
          name: 'lookup',
          variantId: 'var-1',
          code: '09506000134352',
          item: { id: 'item-1', code: 'FAB', name: 'Fabric' },
        },
      },
      {
        code: 'B1',
        route: {
          name: 'lookup',
          lotId: 'lot-1',
          code: 'B1',
          item: { id: 'item-1', code: 'FAB', name: 'Fabric' },
        },
      },
      { code: 'WH1/A/01', route: { name: 'lookup', locationId: 'loc-1', code: 'WH1/A/01' } },
    ],
  });
});
