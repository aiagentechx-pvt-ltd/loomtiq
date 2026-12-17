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

describe('inventory M1 movement types', () => {
  const issueProduction = typeNamed('issue_production');
  const returnProduction = typeNamed('return_production');
  const issueGeneral = typeNamed('issue_general');
  const ship = typeNamed('ship');
  const scrap = typeNamed('scrap');
  const openingBalance = typeNamed('opening_balance');
  const production = typeNamed('production');
  const reversal = typeNamed('reversal');

  const available = 'available' as const;

  it('INV-T22 TC1 allows each type on its routes and refuses one route outside them', () => {
    const cases: Array<{
      type: MovementType;
      allowed: MovementLine;
      refused: MovementLine;
      refusedValue: string;
    }> = [
      {
        type: issueProduction,
        allowed: {
          from: { locationId: 'bin-1', locationType: 'storage', status: available },
          to: { locationId: 'line-1', locationType: 'production', status: available },
          reasonCode: null,
          sourceDocumentType: null,
        },
        refused: {
          from: { locationId: 'bin-1', locationType: 'quality', status: available },
          to: { locationId: 'line-1', locationType: 'production', status: available },
          reasonCode: null,
          sourceDocumentType: null,
        },
        refusedValue: 'quality to production',
      },
      {
        type: returnProduction,
        allowed: {
          from: { locationId: 'line-1', locationType: 'production', status: available },
          to: { locationId: 'bin-1', locationType: 'storage', status: available },
          reasonCode: null,
          sourceDocumentType: null,
        },
        refused: {
          from: { locationId: 'line-1', locationType: 'production', status: available },
          to: { locationId: 'cust-1', locationType: 'customer', status: available },
          reasonCode: null,
          sourceDocumentType: null,
        },
        refusedValue: 'production to customer',
      },
      {
        type: issueGeneral,
        allowed: {
          from: { locationId: 'bin-1', locationType: 'storage', status: available },
          to: { locationId: 'cost-1', locationType: 'consumption', status: available },
          reasonCode: 'sample',
          sourceDocumentType: null,
        },
        refused: {
          from: { locationId: 'bin-1', locationType: 'quality', status: available },
          to: { locationId: 'cost-1', locationType: 'consumption', status: available },
          reasonCode: 'sample',
          sourceDocumentType: null,
        },
        refusedValue: 'quality to consumption',
      },
      {
        type: ship,
        allowed: {
          from: { locationId: 'bin-1', locationType: 'storage', status: available },
          to: { locationId: 'cust-1', locationType: 'customer', status: available },
          reasonCode: null,
          sourceDocumentType: 'dispatch',
        },
        refused: {
          from: { locationId: 'bin-1', locationType: 'production', status: available },
          to: { locationId: 'cust-1', locationType: 'customer', status: available },
          reasonCode: null,
          sourceDocumentType: 'dispatch',
        },
        refusedValue: 'production to customer',
      },
      {
        type: scrap,
        allowed: {
          from: { locationId: 'bin-1', locationType: 'storage', status: 'damaged' },
          to: { locationId: 'scrap-1', locationType: 'scrap', status: 'damaged' },
          reasonCode: 'write_off',
          sourceDocumentType: null,
        },
        refused: {
          from: { locationId: 'supp-1', locationType: 'supplier', status: available },
          to: { locationId: 'scrap-1', locationType: 'scrap', status: available },
          reasonCode: 'write_off',
          sourceDocumentType: null,
        },
        refusedValue: 'supplier to scrap',
      },
      {
        type: openingBalance,
        allowed: {
          from: { locationId: 'open-1', locationType: 'opening', status: available },
          to: { locationId: 'bin-1', locationType: 'storage', status: available },
          reasonCode: null,
          sourceDocumentType: null,
        },
        refused: {
          from: { locationId: 'open-1', locationType: 'opening', status: available },
          to: { locationId: 'cust-1', locationType: 'customer', status: available },
          reasonCode: null,
          sourceDocumentType: null,
        },
        refusedValue: 'opening to customer',
      },
      {
        type: production,
        allowed: {
          from: { locationId: 'line-1', locationType: 'production', status: available },
          to: { locationId: 'cost-1', locationType: 'consumption', status: available },
          reasonCode: null,
          sourceDocumentType: 'job',
        },
        refused: {
          from: { locationId: 'bin-1', locationType: 'storage', status: available },
          to: { locationId: 'cost-1', locationType: 'consumption', status: available },
          reasonCode: null,
          sourceDocumentType: 'job',
        },
        refusedValue: 'storage to consumption',
      },
      {
        type: reversal,
        allowed: {
          from: { locationId: 'cust-1', locationType: 'customer', status: available },
          to: { locationId: 'bin-1', locationType: 'storage', status: available },
          reasonCode: 'posted_in_error',
          sourceDocumentType: null,
        },
        // Reversal lists every real location type; a made-up type is the only outside route.
        refused: {
          from: {
            locationId: 'bin-1',
            locationType: 'moon' as MovementLine['from']['locationType'],
            status: available,
          },
          to: { locationId: 'bin-2', locationType: 'storage', status: available },
          reasonCode: 'posted_in_error',
          sourceDocumentType: null,
        },
        refusedValue: 'moon to storage',
      },
    ];

    for (const { type, allowed, refused, refusedValue } of cases) {
      expect(problemNames(type, allowed), `${type.key} allowed`).toEqual([]);
      expect(checkMovementLine(type, refused), `${type.key} refused`).toEqual([
        { problem: 'route_not_allowed', value: refusedValue },
      ]);
    }
  });

  it('INV-T22 TC2 refuses held or damaged stock on issue and ship, and lets scrap take every status', () => {
    const base = {
      from: { locationId: 'bin-1', locationType: 'storage' as const, status: available },
      to: { locationId: 'sink-1', locationType: 'production' as const, status: available },
      reasonCode: null,
      sourceDocumentType: null,
    };
    for (const status of ['quality_hold', 'blocked', 'damaged'] as const) {
      expect(
        problemNames(issueProduction, {
          ...base,
          from: { ...base.from, status },
          to: { ...base.to, status },
        }),
      ).toContain('status_not_allowed');
      expect(
        problemNames(issueGeneral, {
          ...base,
          from: { ...base.from, status },
          to: { locationId: 'cost-1', locationType: 'consumption', status },
          reasonCode: 'sample',
        }),
      ).toContain('status_not_allowed');
      expect(
        problemNames(ship, {
          ...base,
          from: { ...base.from, status },
          to: { locationId: 'cust-1', locationType: 'customer', status },
          sourceDocumentType: 'dispatch',
        }),
      ).toContain('status_not_allowed');
    }

    for (const status of ['available', 'quality_hold', 'blocked', 'damaged'] as const) {
      expect(
        problemNames(scrap, {
          from: { locationId: 'bin-1', locationType: 'storage', status },
          to: { locationId: 'scrap-1', locationType: 'scrap', status },
          reasonCode: 'write_off',
          sourceDocumentType: null,
        }),
      ).toEqual([]);
    }
  });

  it('INV-T22 TC3 lets production consume and output, and refuses storage to consumption', () => {
    expect(
      problemNames(production, {
        from: { locationId: 'line-1', locationType: 'production', status: available },
        to: { locationId: 'cost-1', locationType: 'consumption', status: available },
        reasonCode: null,
        sourceDocumentType: 'job',
      }),
    ).toEqual([]);
    expect(
      problemNames(production, {
        from: { locationId: 'out-1', locationType: 'production_output', status: available },
        to: { locationId: 'bin-1', locationType: 'storage', status: available },
        reasonCode: null,
        sourceDocumentType: 'job',
      }),
    ).toEqual([]);
    expect(
      checkMovementLine(production, {
        from: { locationId: 'bin-1', locationType: 'storage', status: available },
        to: { locationId: 'cost-1', locationType: 'consumption', status: available },
        reasonCode: null,
        sourceDocumentType: 'job',
      }),
    ).toEqual([{ problem: 'route_not_allowed', value: 'storage to consumption' }]);
  });
});

describe('inspection move rules', () => {
  const namedMove: MovementLine = {
    from: { locationId: 'bin-1', locationType: 'quality', status: 'available' },
    to: { locationId: 'bin-2', locationType: 'quality', status: 'available' },
    reasonCode: null,
    sourceDocumentType: 'inspection_request',
  };

  it('INS-T01 TC4 lets a transfer name a source document and still refuses one on a put-away', () => {
    expect(problemNames(transfer, namedMove)).toEqual([]);
    expect(
      problemNames(putAway, {
        ...namedMove,
        from: { ...namedMove.from, locationType: 'receiving' },
        to: { ...namedMove.to, locationType: 'storage' },
      }),
    ).toEqual(['source_document_not_allowed']);
  });
});

describe('pack and unpack movement types', () => {
  const inPlace: MovementLine = {
    from: { locationId: 'bin-1', locationType: 'storage', status: 'quality_hold' },
    to: { locationId: 'bin-1', locationType: 'storage', status: 'quality_hold' },
    reasonCode: null,
    sourceDocumentType: null,
  };

  it.each(['pack', 'unpack'])(
    'INV-M2-T13 TC9 %s keeps the place and the status, takes no reason and does not value stock',
    (key) => {
      const type = typeNamed(key);
      expect(problemNames(type, inPlace)).toEqual([]);
      expect(
        problemNames(type, { ...inPlace, to: { ...inPlace.to, locationId: 'bin-2' } }),
      ).toEqual(['location_must_stay']);
      expect(
        problemNames(type, { ...inPlace, to: { ...inPlace.to, status: 'available' } }),
      ).toEqual(['status_must_stay']);
      expect(problemNames(type, { ...inPlace, reasonCode: 'rush' })).toEqual([
        'reason_not_allowed',
      ]);
      expect(
        problemNames(type, {
          ...inPlace,
          from: { ...inPlace.from, locationType: 'supplier' },
          to: { ...inPlace.to, locationType: 'supplier' },
        }),
      ).toEqual(['route_not_allowed']);
      expect(type).toMatchObject({
        affectsValuation: false,
        reversible: true,
        permissionKey: `inventory.${key}.save`,
      });
    },
  );
});
