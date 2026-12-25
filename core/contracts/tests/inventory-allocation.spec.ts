import { inventoryCommandLimits } from '../src/inventory-commands';
import {
  allocateCommandSchema,
  allocateResultSchema,
  allocationLimits,
  allocationMessages,
  allocationPaths,
  allocationProposalQuerySchema,
  allocationProposalSchema,
  allocationSkipReasons,
  issueAgainstRequestCommandSchema,
  issueAgainstRequestResultSchema,
  releaseReservationsCommandSchema,
  releaseReservationsResultSchema,
  requestReservationsSchema,
  reservationRowSchema,
  reservationStates,
} from '../src/inventory-allocation';

const id = '0199b2a0-7c31-7abc-8def-000000000010';
const secondId = '0199b2a0-7c31-7abc-8def-000000000011';
const kilograms = { value: '2.5', unit: 'KGM' };
const location = { id, code: 'STG-1' };
const policy = { id: 'fifo', version: 1 };

const allocateBody = {
  commandId: id,
  businessDate: '2026-12-11',
  requestLineIds: [id],
};

const releaseBody = {
  commandId: id,
  reasonCode: 'no_longer_needed',
  reservationIds: [id],
};

const issueBody = {
  commandId: id,
  businessDate: '2026-12-11',
  materialRequestId: id,
  lines: [{ reservationId: id, quantity: kilograms }],
};

const proposal = {
  lines: [
    {
      requestLineId: id,
      policy,
      need: kilograms,
      taken: [{ stockKeyId: id, location, quantity: kilograms }],
      skipped: [
        {
          stockKeyId: secondId,
          location: { id: secondId, code: 'PRD-1' },
          quantity: kilograms,
          reason: 'not_available' as const,
        },
      ],
      short: { value: '0', unit: 'KGM' },
    },
  ],
};

const reservation = {
  reservationId: id,
  requestLineId: secondId,
  item: { id, code: 'item_a', name: 'Item A' },
  stockKeyId: id,
  location,
  reserved: kilograms,
  consumed: { value: '0', unit: 'KGM' },
  released: { value: '0', unit: 'KGM' },
  state: 'open' as const,
  policy,
  reservedAt: '2026-12-11T08:00:00.000Z',
  reservedBy: { id, name: 'clerk@example.com' },
};

function pathsOf(parse: { error?: { issues: { path: PropertyKey[] }[] } }) {
  return (parse.error?.issues ?? []).map((issue) => issue.path.join('.'));
}

function messagesOf(parse: { error?: { issues: { message: string }[] } }) {
  return (parse.error?.issues ?? []).map((issue) => issue.message);
}

function uuidsAt(count: number) {
  return Array.from(
    { length: count },
    (_, index) => `0199b2a0-7c31-7abc-8def-${String(index).padStart(12, '0')}`,
  );
}

describe('allocation commands', () => {
  it('MRI-T00b TC1 accepts allocate, release and issue samples, and turns a comma query into two ids', () => {
    expect(allocateCommandSchema.parse(allocateBody).requestLineIds).toEqual([id]);
    expect(releaseReservationsCommandSchema.parse(releaseBody).reservationIds).toEqual([id]);
    expect(issueAgainstRequestCommandSchema.parse(issueBody).lines).toHaveLength(1);
    expect(
      allocationProposalQuerySchema.parse({ requestLineIds: `${id},${secondId}` }).requestLineIds,
    ).toEqual([id, secondId]);
    expect(allocationPaths.allocate).toBe('/v1/inventory/allocations');
    expect(allocationPaths.issue).toBe('/v1/inventory/material-requests/issue');
  });

  it.each([
    {
      name: 'duplicate allocate line ids',
      run: () => allocateCommandSchema.safeParse({ ...allocateBody, requestLineIds: [id, id] }),
      path: 'requestLineIds',
      message: allocationMessages.requestLineIdsRepeated,
    },
    {
      name: '51 proposal ids',
      run: () =>
        allocationProposalQuerySchema.safeParse({
          requestLineIds: uuidsAt(allocationLimits.proposalLineIdsMax + 1),
        }),
      path: 'requestLineIds',
      message: allocationMessages.requestLineIdsTooMany,
    },
    {
      name: 'an empty reservation list',
      run: () => releaseReservationsCommandSchema.safeParse({ ...releaseBody, reservationIds: [] }),
      path: 'reservationIds',
      message: allocationMessages.reservationIdsRequired,
    },
    {
      name: 'issue quantity zero',
      run: () =>
        issueAgainstRequestCommandSchema.safeParse({
          ...issueBody,
          lines: [{ reservationId: id, quantity: { value: '0', unit: 'KGM' } }],
        }),
      path: 'lines.0.quantity.value',
    },
  ])('MRI-T00b TC2 refuses $name at the named field', ({ run, path, message }) => {
    const result = run();
    expect(result.success).toBe(false);
    expect(pathsOf(result)).toContain(path);
    if (message !== undefined) {
      expect(messagesOf(result)).toContain(message);
    }
  });

  it('MRI-T00b TC2 keeps allocate line ids inside the shared command limit', () => {
    expect(
      allocateCommandSchema.safeParse({
        ...allocateBody,
        requestLineIds: uuidsAt(inventoryCommandLimits.linesMax + 1),
      }).success,
    ).toBe(false);
  });
});

describe('allocation responses', () => {
  it('MRI-T00b TC3 accepts a proposal, allocate result, reservations and issue result with known enums', () => {
    const [proposalLine] = proposal.lines;
    const [skippedLine] = proposalLine.skipped;
    expect(allocationProposalSchema.parse(proposal).lines[0]?.skipped[0]?.reason).toBe(
      'not_available',
    );
    expect(
      allocateResultSchema.parse({
        commandId: id,
        lines: [
          {
            requestLineId: id,
            policy,
            taken: [{ reservationId: id, stockKeyId: id, location, quantity: kilograms }],
            short: { value: '0', unit: 'KGM' },
          },
        ],
      }).commandId,
    ).toBe(id);
    expect(releaseReservationsResultSchema.parse({ commandId: id, released: [] }).released).toEqual(
      [],
    );
    expect(requestReservationsSchema.parse({ rows: [reservation] }).rows).toHaveLength(1);
    for (const state of reservationStates) {
      expect(reservationRowSchema.safeParse({ ...reservation, state }).success).toBe(true);
    }
    for (const reason of allocationSkipReasons) {
      expect(
        allocationProposalSchema.safeParse({
          lines: [{ ...proposalLine, skipped: [{ ...skippedLine, reason }] }],
        }).success,
      ).toBe(true);
    }
    expect(
      issueAgainstRequestResultSchema.parse({
        commandId: id,
        movementId: secondId,
        requestState: 'open',
        lines: [
          {
            reservationId: id,
            lineId: secondId,
            fromStockKeyId: id,
            toStockKeyId: secondId,
          },
        ],
      }).requestState,
    ).toBe('open');
  });

  it('MRI-T00b TC3 refuses a skip reason outside the list and a reservation state outside the three', () => {
    const [proposalLine] = proposal.lines;
    const [skippedLine] = proposalLine.skipped;
    expect(
      allocationProposalSchema.safeParse({
        lines: [{ ...proposalLine, skipped: [{ ...skippedLine, reason: 'wrong_lot' }] }],
      }).success,
    ).toBe(false);
    expect(reservationRowSchema.safeParse({ ...reservation, state: 'held' }).success).toBe(false);
  });

  it('#1540 TC5 has a skip reason for expired stock', () => {
    expect(allocationSkipReasons).toContain('expired');
  });
});
