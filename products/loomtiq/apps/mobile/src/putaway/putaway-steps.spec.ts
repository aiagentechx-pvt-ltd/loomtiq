import type { PutAwayQueueRow, ScanReference } from '@loomtiq/contracts';
import {
  NOTHING_SCANNED,
  applyScan,
  currentStep,
  differsFromSuggestion,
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

const ids = (...codes: string[]) =>
  splitQueue(codes.map((code) => row('handling_unit', code))).units;
const takenId = (units: ReturnType<typeof ids>, skipped: ReadonlySet<string>) =>
  unitToTake(units, skipped)?.unit.handlingUnit.id;

it('APP-FA07 TC1 a skipped unit passes to the next, and skipping the last starts the round again', () => {
  const units = ids('a', 'b');
  expect(unitToTake(units, new Set())?.position).toBe(1);
  const afterFirst = skipUnit(new Set(), 'a', units);
  expect(takenId(units, afterFirst)).toBe('b');
  expect(unitToTake(units, afterFirst)?.position).toBe(2);
  const afterAll = skipUnit(afterFirst, 'b', units);
  expect(takenId(units, afterAll)).toBe('a');
  expect(unitToTake([], new Set())).toBeUndefined();
});

it('APP-FA07 TC1 skipping the only unit offers it again', () => {
  const units = ids('a');
  expect(takenId(units, skipUnit(new Set(), 'a', units))).toBe('a');
});

it('APP-FA07 TC1 after a unit leaves the queue, the round ends only when every unit now present was skipped', () => {
  const skippedBeforeReread = skipUnit(
    skipUnit(new Set(), 'a', ids('a', 'b', 'c', 'd')),
    'b',
    ids('b', 'c', 'd'),
  );
  const present = ids('b', 'c', 'd');
  expect(takenId(present, skippedBeforeReread)).toBe('c');
  const afterC = skipUnit(skippedBeforeReread, 'c', present);
  expect(takenId(present, afterC)).toBe('d');
  expect(takenId(present, skipUnit(afterC, 'd', present))).toBe('b');
});

it('APP-FA07 TC1 when the units left were all skipped, the next skip moves on instead of showing the same unit', () => {
  const stale = new Set(['b', 'c']);
  const present = ids('b', 'c');
  expect(takenId(present, stale)).toBe('b');
  expect(takenId(present, skipUnit(stale, 'b', present))).toBe('c');
});

it('RCK-11 TC2 a bin equal to the suggested place does not differ, and with no suggestion nothing differs', () => {
  const bin = { locationId: BIN_ID, path: 'Fabric store/F-B07-03' };
  expect(differsFromSuggestion(bin, BIN_ID)).toBe(false);
  expect(differsFromSuggestion(bin, undefined)).toBe(false);
  expect(differsFromSuggestion(null, BIN_ID)).toBe(false);
});

it('RCK-11 TC3 a bin other than the suggested place differs', () => {
  const bin = { locationId: BIN_ID, path: 'Fabric store/F-B07-03' };
  expect(differsFromSuggestion(bin, OTHER_BIN_ID)).toBe(true);
});
