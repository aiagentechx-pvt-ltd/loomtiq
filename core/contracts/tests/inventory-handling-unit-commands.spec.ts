import {
  inventoryCommandErrors,
  inventoryCommandLimits,
  inventoryCommandMessages,
  inventoryMovementPaths,
} from '../src/inventory-commands';
import {
  handlingUnitErrors,
  handlingUnitMessages,
  handlingUnitPaths,
  moveHandlingUnitsCommandSchema,
  nestHandlingUnitCommandSchema,
  packCommandSchema,
} from '../src/inventory-handling-unit-commands';
import { trackingCommandPaths, trackingErrors } from '../src/inventory-tracking-commands';

const id = '0199b2a0-7c31-7abc-8def-000000000010';
const secondId = '0199b2a0-7c31-7abc-8def-000000000011';
const kilograms = { value: '2.5', unit: 'KGM' };
const envelope = { commandId: id, businessDate: '2026-12-14' };
const stockLine = { stockKeyId: id, quantity: kilograms };

type Failure = { error?: { issues: { path: PropertyKey[]; message: string }[] } };

const issuesOf = (result: Failure) => result.error?.issues ?? [];
const issuePaths = (result: Failure) => issuesOf(result).map((issue) => issue.path.join('.'));
const issueMessages = (result: Failure) => issuesOf(result).map((issue) => issue.message);

describe('handling unit commands', () => {
  it('INV-M2-T03 TC1 accepts both pack targets and refuses a new unit without typeKey, with a null code, or with too many lines', () => {
    expect(
      packCommandSchema.parse({
        ...envelope,
        handlingUnit: { kind: 'existing', handlingUnitId: id },
        lines: [stockLine],
      }),
    ).toEqual({
      ...envelope,
      handlingUnit: { kind: 'existing', handlingUnitId: id },
      lines: [stockLine],
    });

    expect(
      packCommandSchema.parse({
        ...envelope,
        handlingUnit: { kind: 'new', code: 'HU-1', typeKey: 'carton' },
        lines: [stockLine],
      }),
    ).toEqual({
      ...envelope,
      handlingUnit: { kind: 'new', code: 'HU-1', typeKey: 'carton', parent: null, attributes: [] },
      lines: [stockLine],
    });

    const missingType = packCommandSchema.safeParse({
      ...envelope,
      handlingUnit: { kind: 'new', code: 'HU-2' },
      lines: [stockLine],
    });
    expect(issuePaths(missingType).some((path) => path.includes('typeKey'))).toBe(true);

    const nullCode = packCommandSchema.safeParse({
      ...envelope,
      handlingUnit: { kind: 'new', code: null, typeKey: 'carton' },
      lines: [stockLine],
    });
    expect(issuePaths(nullCode).some((path) => path.includes('code'))).toBe(true);

    const tooManyLines = packCommandSchema.safeParse({
      ...envelope,
      handlingUnit: { kind: 'existing', handlingUnitId: id },
      lines: Array.from({ length: inventoryCommandLimits.linesMax + 1 }, () => stockLine),
    });
    expect(issueMessages(tooManyLines)).toContain(inventoryCommandMessages.linesTooMany);
  });

  it('INV-M2-T03 TC2 refuses an empty move, a bad unit id or a repeated unit, and defaults sourceDocument to null', () => {
    const empty = moveHandlingUnitsCommandSchema.safeParse({
      ...envelope,
      lines: [],
    });
    expect(issueMessages(empty)).toContain(inventoryCommandMessages.linesRequired);

    const badUnit = moveHandlingUnitsCommandSchema.safeParse({
      ...envelope,
      lines: [{ handlingUnitId: 'not-a-uuid', toLocationId: secondId }],
    });
    expect(issuePaths(badUnit).some((path) => path.includes('handlingUnitId'))).toBe(true);

    const repeated = moveHandlingUnitsCommandSchema.safeParse({
      ...envelope,
      lines: [
        { handlingUnitId: id, toLocationId: secondId },
        { handlingUnitId: id, toLocationId: secondId },
      ],
    });
    expect(issueMessages(repeated)).toContain(handlingUnitMessages.repeated);

    expect(
      moveHandlingUnitsCommandSchema.parse({
        ...envelope,
        lines: [{ handlingUnitId: id, toLocationId: secondId }],
      }).sourceDocument,
    ).toBeNull();
  });

  it('INV-M2-T03 TC3 accepts a null parent on nest and refuses a unit as its own parent', () => {
    expect(
      nestHandlingUnitCommandSchema.parse({
        commandId: id,
        handlingUnitId: id,
        parentHandlingUnitId: null,
      }),
    ).toEqual({
      commandId: id,
      handlingUnitId: id,
      parentHandlingUnitId: null,
    });

    const ownParent = nestHandlingUnitCommandSchema.safeParse({
      commandId: id,
      handlingUnitId: id,
      parentHandlingUnitId: id,
    });
    expect(issueMessages(ownParent)).toContain(handlingUnitMessages.ownParent);
    expect(issuePaths(ownParent)).toContain('parentHandlingUnitId');
  });

  it('INV-M2-T03 TC4 keeps every handling-unit movement path under /v1/inventory/movements/ and distinct from inventory movement paths', () => {
    const inventoryPaths = new Set<string>(Object.values(inventoryMovementPaths));
    const handlingMovementPaths = [
      handlingUnitPaths.pack,
      handlingUnitPaths.unpack,
      handlingUnitPaths.putAway,
      handlingUnitPaths.transfer,
      handlingUnitPaths.issueToProduction,
      handlingUnitPaths.returnFromProduction,
      handlingUnitPaths.shipUnits,
      handlingUnitPaths.changeStatus,
    ];

    for (const path of handlingMovementPaths) {
      expect(path.startsWith('/v1/inventory/movements/')).toBe(true);
      expect(inventoryPaths.has(path)).toBe(false);
    }
    expect(new Set(handlingMovementPaths).size).toBe(handlingMovementPaths.length);
  });

  it('INV-M2-T22 TC7 keeps the nest path apart from every movement path', () => {
    const movementPaths = new Set<string>([
      ...Object.values(inventoryMovementPaths),
      handlingUnitPaths.pack,
      handlingUnitPaths.unpack,
      handlingUnitPaths.putAway,
      handlingUnitPaths.transfer,
      handlingUnitPaths.issueToProduction,
      handlingUnitPaths.returnFromProduction,
      handlingUnitPaths.shipUnits,
      handlingUnitPaths.changeStatus,
      handlingUnitPaths.parent,
      ...Object.values(trackingCommandPaths),
    ]);

    expect(handlingUnitPaths.nest.startsWith('/v1/inventory/')).toBe(true);
    expect(movementPaths.has(handlingUnitPaths.nest)).toBe(false);
  });

  it('INV-M2-T03 TC5 keeps handling unit error codes distinct from tracking and inventory command errors', () => {
    const handlingCodes = Object.values(handlingUnitErrors).map((entry) => entry.code);
    const trackingCodes = Object.values(trackingErrors).map((entry) => entry.code);
    const inventoryCodes = Object.values(inventoryCommandErrors).map((entry) => entry.code);
    const allCodes = [...handlingCodes, ...trackingCodes, ...inventoryCodes];
    expect(new Set(allCodes).size).toBe(allCodes.length);
  });
});
