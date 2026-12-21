import {
  inspectionMoveErrors,
  inspectionMovePaths,
  inspectionMoveSourceType,
  movableRequestStates,
  moveToInspectionSchema,
} from '../src/quality-inspection-move';

const id = '0199b2a0-7c31-7abc-8def-000000000010';
const versionFourId = 'f47ac10b-58cc-4372-a567-0e02b2c3d479';

const body = {
  commandId: id,
  businessDate: '2026-11-25',
  requestId: id,
  expectedRequestVersion: 3,
  toLocationId: id,
};

function issuePaths(result: { error?: { issues: { path: PropertyKey[] }[] } }) {
  return result.error?.issues.map((issue) => issue.path.join('.')) ?? [];
}

describe('move to inspection', () => {
  it('INS-T00a TC1 accepts a move of a request to a place and leaves out a quantity', () => {
    const parsed = moveToInspectionSchema.parse({ ...body, quantity: { value: '5', unit: 'KGM' } });
    expect(parsed.expectedRequestVersion).toBe(3);
    expect(parsed).not.toHaveProperty('quantity');
  });

  it.each([
    ['no business date', { businessDate: undefined }, 'businessDate'],
    ['a command id that is not version 7', { commandId: versionFourId }, 'commandId'],
    ['version 0', { expectedRequestVersion: 0 }, 'expectedRequestVersion'],
    ['a place that is not a UUID', { toLocationId: 'INS-01' }, 'toLocationId'],
  ])('INS-T00a TC2 refuses %s at the field', (_name, change, path) => {
    const result = moveToInspectionSchema.safeParse({ ...body, ...change });
    expect(issuePaths(result)).toContain(path);
  });

  it('INS-T00a TC1 names the endpoint, the transfer source type and the movable states', () => {
    expect(inspectionMovePaths.move).toBe('/v1/quality/requests/{requestId}/move-to-inspection');
    expect(inspectionMoveSourceType).toBe('inspection_request');
    expect(movableRequestStates).toEqual(['requested', 'ready']);
  });
});

describe('request of handling units', () => {
  it('QUA-U1 TC6 names the error for a request made of units', () => {
    expect(inspectionMoveErrors.unitsNotMovable.code).toBe('inspection_request_units_not_movable');
  });
});
