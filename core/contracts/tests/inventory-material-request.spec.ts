import { inventoryCommandLimits } from '../src/inventory-commands';
import {
  cancelMaterialRequestCommandSchema,
  materialRequestListQuerySchema,
  materialRequestMessages,
  materialRequestPaths,
  materialRequestSchema,
  materialRequestStates,
  raiseMaterialRequestCommandSchema,
} from '../src/inventory-material-request';

const id = '0199b2a0-7c31-7abc-8def-000000000010';
const secondId = '0199b2a0-7c31-7abc-8def-000000000011';
const versionFourId = 'f47ac10b-58cc-4372-a567-0e02b2c3d479';
const kilograms = { value: '2.5', unit: 'KGM' };

const raiseBody = {
  commandId: id,
  businessDate: '2026-12-11',
  forDocument: { type: 'order', id, code: 'ORD-1' },
  neededBy: '2026-12-15',
  toLocationId: id,
  lines: [{ itemId: id, variantId: null, quantity: kilograms }],
};

function issuePaths(result: { error?: { issues: { path: PropertyKey[]; message: string }[] } }) {
  return result.error?.issues.map((issue) => issue.path.join('.')) ?? [];
}

function issueMessages(result: { error?: { issues: { path: PropertyKey[]; message: string }[] } }) {
  return result.error?.issues.map((issue) => issue.message) ?? [];
}

describe('raise material request', () => {
  it('MRI-T00 TC1 accepts a full body and defaults forDocument to null when omitted', () => {
    expect(raiseMaterialRequestCommandSchema.parse(raiseBody).forDocument).toEqual(
      raiseBody.forDocument,
    );
    const { forDocument: _omitted, ...withoutDocument } = raiseBody;
    expect(raiseMaterialRequestCommandSchema.parse(withoutDocument).forDocument).toBeNull();
  });

  it.each([
    { name: 'no lines', change: { lines: [] }, path: 'lines' },
    {
      name: '501 lines',
      change: {
        lines: Array.from(
          { length: inventoryCommandLimits.linesMax + 1 },
          () => raiseBody.lines[0],
        ),
      },
      path: 'lines',
    },
    {
      name: 'quantity zero',
      change: {
        lines: [{ itemId: id, variantId: null, quantity: { value: '0', unit: 'KGM' } }],
      },
      path: 'lines.0.quantity.value',
    },
    {
      name: 'neededBy before businessDate',
      change: { neededBy: '2026-12-10' },
      path: 'neededBy',
      message: materialRequestMessages.neededByBeforeRaised,
    },
    {
      name: 'the same item twice',
      change: {
        lines: [
          { itemId: id, variantId: null, quantity: kilograms },
          { itemId: id, variantId: null, quantity: kilograms },
        ],
      },
      path: 'lines',
      message: materialRequestMessages.duplicateLine,
    },
    {
      name: 'a command id that is not UUIDv7',
      change: { commandId: versionFourId },
      path: 'commandId',
    },
    {
      name: 'forDocument.type with capitals',
      change: { forDocument: { type: 'Order', id, code: 'ORD-1' } },
      path: 'forDocument.type',
    },
  ])('MRI-T00 TC2 refuses $name at the named field', ({ change, path, message }) => {
    const result = raiseMaterialRequestCommandSchema.safeParse({ ...raiseBody, ...change });
    expect(result.success).toBe(false);
    expect(issuePaths(result)).toContain(path);
    if (message !== undefined) {
      expect(issueMessages(result)).toContain(message);
    }
  });

  it('MRI-T00 TC2 refuses expectedVersion 0 on cancel', () => {
    const cancel = {
      commandId: id,
      materialRequestId: id,
      expectedVersion: 1,
      reasonCode: 'no_longer_needed',
    };
    expect(cancelMaterialRequestCommandSchema.safeParse(cancel).success).toBe(true);
    expect(
      cancelMaterialRequestCommandSchema.safeParse({ ...cancel, expectedVersion: 0 }).success,
    ).toBe(false);
  });
});

describe('material request read', () => {
  const quantity = { value: '10', unit: 'KGM' };
  const request = {
    materialRequestId: id,
    number: 'MR-1',
    state: 'open' as const,
    forDocument: { type: 'order', code: 'ORD-1' },
    neededBy: '2026-12-15',
    toLocation: { id, code: 'PRD-1' },
    lineCount: 1,
    raisedAt: '2026-12-11T08:00:00.000Z',
    raisedBy: { id, name: 'clerk@example.com' },
    version: 1,
    note: null,
    lines: [
      {
        lineId: secondId,
        lineNo: 1,
        item: { id, code: 'item_a', name: 'Item A' },
        variant: null,
        requested: quantity,
        allocated: { value: '4', unit: 'KGM' },
        issued: { value: '2', unit: 'KGM' },
        open: { value: '8', unit: 'KGM' },
      },
    ],
  };

  it('MRI-T00 TC3 accepts a sample request with decimal quantities and one of three states', () => {
    expect(materialRequestSchema.parse(request).state).toBe('open');
    for (const state of materialRequestStates) {
      expect(materialRequestSchema.safeParse({ ...request, state }).success).toBe(true);
    }
  });

  it('MRI-T00 TC3 refuses a JavaScript-number quantity and the state draft', () => {
    expect(
      materialRequestSchema.safeParse({
        ...request,
        lines: [{ ...request.lines[0], open: { value: 8, unit: 'KGM' } }],
      }).success,
    ).toBe(false);
    expect(materialRequestSchema.safeParse({ ...request, state: 'draft' }).success).toBe(false);
  });

  it('MRI-T00 keeps the list query page size and the paths in one place', () => {
    expect(materialRequestListQuerySchema.parse({}).pageSize).toBe(50);
    expect(materialRequestListQuerySchema.safeParse({ state: 'draft' }).success).toBe(false);
    expect(materialRequestPaths.requests).toBe('/v1/inventory/material-requests');
    expect(materialRequestPaths.cancel).toBe('/v1/inventory/material-requests/cancel');
  });
});
