import type { PutAwayQueueRow, ScanReference } from '@loomtiq/contracts';
import {
  NOTHING_SCANNED,
  applyScan,
  currentStep,
  skipUnit,
  splitQueue,
  stepStates,
  unitToTake,
} from './putaway-steps';

const UNIT_ID = '0190a3c4-0000-7000-8000-000000000001';
const OTHER_UNIT_ID = '0190a3c4-0000-7000-8000-000000000002';
const BIN_ID = '0190a3c4-0000-7000-8000-000000000003';
const OTHER_BIN_ID = '0190a3c4-0000-7000-8000-000000000004';

const unitRef = (handlingUnitId: string): ScanReference => ({
  kind: 'handling_unit',
  handlingUnitId,
  code: 'PAL-0188',
  typeKey: 'pallet',
});
const binRef = (locationId: string): ScanReference => ({
  kind: 'location',
  locationId,
  path: 'Fabric store/F-B07-03',
});

const row = (kind: 'handling_unit' | 'stock_line', id: string): PutAwayQueueRow => {
  const base = {
    rowKey: id,
    bucket: 'released' as const,
    location: { id: BIN_ID, code: 'RCV', path: 'RCV' },
    contents: [],
    contentsMore: 0,
    lastMovementAt: '2026-11-20T08:00:00.000Z',
  };
  return kind === 'handling_unit'
    ? { ...base, kind, handlingUnit: { id, code: id, typeKey: 'pallet' }, unitCount: 24 }
    : { ...base, kind, stockKeyId: id };
};

it('APP-FA07 TC1 the steps run scan unit, scan bin, confirm', () => {
  const unitScanned = applyScan(NOTHING_SCANNED, UNIT_ID, [unitRef(UNIT_ID)]);
  expect(unitScanned.kind).toBe('accepted');
  if (unitScanned.kind !== 'accepted') return;
  expect(currentStep(unitScanned.progress)).toBe('scanBin');
  const binScanned = applyScan(unitScanned.progress, UNIT_ID, [binRef(BIN_ID)]);
  expect(binScanned.kind === 'accepted' && currentStep(binScanned.progress)).toBe('confirm');
  expect(stepStates(NOTHING_SCANNED)).toEqual({
    scanUnit: 'current',
    scanBin: 'waiting',
    confirm: 'waiting',
  });
  expect(stepStates({ unitScanned: true, bin: { locationId: BIN_ID, path: 'F' } })).toEqual({
    scanUnit: 'done',
    scanBin: 'done',
    confirm: 'current',
  });
});

it('APP-FA07 TC2 another unit at step 1 is refused and the step stays', () => {
  const verdict = applyScan(NOTHING_SCANNED, UNIT_ID, [unitRef(OTHER_UNIT_ID)]);
  expect(verdict).toEqual({ kind: 'refused', reason: 'wrongUnit' });
  expect(applyScan(NOTHING_SCANNED, UNIT_ID, [])).toEqual({
    kind: 'refused',
    reason: 'wrongUnit',
  });
});

it('APP-FA07 TC2 a code that matches two places, or none, is not a bin', () => {
  const scanned = { unitScanned: true, bin: null };
  const refused = { kind: 'refused', reason: 'notOneBin' };
  expect(applyScan(scanned, UNIT_ID, [binRef(BIN_ID), binRef(OTHER_BIN_ID)])).toEqual(refused);
  expect(applyScan(scanned, UNIT_ID, [unitRef(UNIT_ID)])).toEqual(refused);
});

it('APP-FA07 TC1 loose lines are counted and the units keep queue order', () => {
  const split = splitQueue([
    row('stock_line', 'a'),
    row('handling_unit', 'b'),
    row('handling_unit', 'c'),
  ]);
  expect(split.looseLines).toBe(1);
  expect(split.units.map((unit) => unit.handlingUnit.id)).toEqual(['b', 'c']);
});

it('APP-FA07 TC1 a skipped unit passes to the next, and skipping the last starts the round again', () => {
  const { units } = splitQueue([row('handling_unit', 'a'), row('handling_unit', 'b')]);
  expect(unitToTake(units, new Set())?.position).toBe(1);
  const afterFirst = skipUnit(new Set(), 'a', 2);
  expect(unitToTake(units, afterFirst)?.unit.handlingUnit.id).toBe('b');
  expect(unitToTake(units, afterFirst)?.position).toBe(2);
  const afterAll = skipUnit(afterFirst, 'b', 2);
  expect(unitToTake(units, afterAll)?.unit.handlingUnit.id).toBe('a');
  expect(unitToTake([], new Set())).toBeUndefined();
});
