import {
  checkMovementLine,
  coreMovementTypes,
  movementTypesSchema,
  type MovementLine,
  type MovementType,
} from '../domain';

function typeNamed(key: string): MovementType {
  const found = coreMovementTypes.find((type) => type.key === key);
  if (found === undefined) {
    throw new Error(`Core movement type ${key} is missing.`);
  }
  return found;
}

const receipt = typeNamed('receipt');
const adjustment = typeNamed('adjustment');
const statusChange = typeNamed('status_change');
const transfer = typeNamed('transfer');
const putAway = typeNamed('put_away');

const supplierToReceiving: MovementLine = {
  from: { locationId: 'supplier-1', locationType: 'supplier', status: 'available' },
  to: { locationId: 'dock-1', locationType: 'receiving', status: 'available' },
  reasonCode: null,
  sourceDocumentType: null,
};

const storageToStorage: MovementLine = {
  from: { locationId: 'bin-1', locationType: 'storage', status: 'available' },
  to: { locationId: 'bin-2', locationType: 'storage', status: 'available' },
  reasonCode: null,
  sourceDocumentType: null,
};

function problemNames(type: MovementType, line: MovementLine): string[] {
  return checkMovementLine(type, line).map((entry) => entry.problem);
}

function issuesOf(input: unknown): { path: PropertyKey[]; message: string }[] {
  const result = movementTypesSchema.safeParse(input);
  return result.success ? [] : result.error.issues;
}

describe('movement type rules', () => {
  it('INV-T06 TC1 accepts the core types and rejects a duplicate key, an empty route and unknown values', () => {
    expect(issuesOf(coreMovementTypes)).toEqual([]);

    const duplicate = issuesOf([receipt, receipt]);
    expect(duplicate[0]?.path).toEqual([1, 'key']);
    expect(duplicate[0]?.message).toContain('receipt');

    const emptyRoute = issuesOf([{ ...receipt, routes: [{ from: [], to: ['storage'] }] }]);
    expect(emptyRoute[0]?.path).toEqual([0, 'routes', 0, 'from']);

    const unknownLocation = issuesOf([
      { ...receipt, routes: [{ from: ['moon'], to: ['storage'] }] },
    ]);
    expect(unknownLocation[0]?.path).toEqual([0, 'routes', 0, 'from', 0]);

    const unknownStatus = issuesOf([{ ...receipt, statuses: ['lost'] }]);
    expect(unknownStatus[0]?.path).toEqual([0, 'statuses', 0]);
  });

  it('INV-T06 TC2 allows a receipt from the supplier and refuses one from storage', () => {
    expect(problemNames(receipt, supplierToReceiving)).toEqual([]);

    const fromStorage = {
      ...supplierToReceiving,
      from: { locationId: 'bin-1', locationType: 'storage', status: 'available' },
    } as const;
    expect(checkMovementLine(receipt, fromStorage)).toEqual([
      { problem: 'route_not_allowed', value: 'storage to receiving' },
    ]);
  });

  it('INV-T06 TC3 lets an adjustment go in or out of the adjustment location and asks for a reason', () => {
    const into: MovementLine = {
      from: { locationId: 'adj-1', locationType: 'adjustment', status: 'available' },
      to: { locationId: 'bin-1', locationType: 'storage', status: 'available' },
      reasonCode: 'count_gain',
      sourceDocumentType: null,
    };
    const out: MovementLine = { from: into.to, to: into.from, reasonCode: 'count_loss', sourceDocumentType: null };

    expect(problemNames(adjustment, into)).toEqual([]);
    expect(problemNames(adjustment, out)).toEqual([]);
    expect(problemNames(adjustment, { ...storageToStorage, reasonCode: 'count_gain' })).toEqual([
      'route_not_allowed',
    ]);
    expect(problemNames(adjustment, { ...into, reasonCode: null })).toEqual(['reason_required']);
  });

  it('INV-T06 TC4 holds a status change in its place and a transfer to a new place with the same status', () => {
    const sameStatus: MovementLine = {
      from: { locationId: 'bin-1', locationType: 'storage', status: 'available' },
      to: { locationId: 'bin-1', locationType: 'storage', status: 'available' },
      reasonCode: 'inspection',
      sourceDocumentType: null,
    };
    const elsewhere: MovementLine = {
      ...sameStatus,
      to: { locationId: 'bin-2', locationType: 'storage', status: 'quality_hold' },
    };

    expect(problemNames(statusChange, sameStatus)).toEqual(['status_must_change']);
    expect(problemNames(statusChange, elsewhere)).toEqual(['location_must_stay']);
    expect(problemNames(transfer, { ...storageToStorage, to: sameStatus.to, from: sameStatus.from })).toEqual([
      'location_must_change',
    ]);
    expect(problemNames(transfer, { ...storageToStorage, to: elsewhere.to })).toEqual([
      'status_must_stay',
    ]);
  });

  it('INV-T06 TC5 refuses a reason on a put-away and returns every problem on a line', () => {
    const putAwayLine: MovementLine = {
      from: { locationId: 'dock-1', locationType: 'receiving', status: 'available' },
      to: { locationId: 'bin-1', locationType: 'storage', status: 'available' },
      reasonCode: null,
      sourceDocumentType: null,
    };

    expect(problemNames(putAway, putAwayLine)).toEqual([]);
    expect(checkMovementLine(putAway, { ...putAwayLine, reasonCode: 'rush' })).toEqual([
      { problem: 'reason_not_allowed', value: 'rush' },
    ]);
    expect(
      problemNames(putAway, {
        ...putAwayLine,
        to: { locationId: 'dock-1', locationType: 'customer', status: 'damaged' },
        reasonCode: 'rush',
        sourceDocumentType: 'purchase_order',
      }),
    ).toEqual([
      'route_not_allowed',
      'status_must_stay',
      'location_must_change',
      'reason_not_allowed',
      'source_document_not_allowed',
    ]);
  });
});
