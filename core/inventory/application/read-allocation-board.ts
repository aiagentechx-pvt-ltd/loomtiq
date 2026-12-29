import {
  allocationBoardPageSchema,
  allocationBoardQuerySchema,
  type AllocationBoardPage,
} from '@loomtiq/contracts';
import { parseDecimal, plainString } from '@loomtiq/decimal';
import { decodeIdCursor, encodeIdCursor } from '../domain/page-cursor';
import type { AllocationPolicyPack } from '../domain/allocation-policy';
import { loadBoardLines } from '../infra/allocation-board-queries';
import { coverageOfLine, loadStockOfLines, windowDays } from './allocation-board-lines';
import {
  parseQuery,
  readInScope,
  type InventoryReadPorts,
  type InventoryReader,
} from './read-deps';

/** The pack names a policy by its message key. A line with no hold uses the default policy. */
function policyNameOf(
  policyId: string | null,
  allocationPolicy: (() => AllocationPolicyPack) | undefined,
): string | null {
  if (allocationPolicy === undefined) {
    return null;
  }
  const pack = allocationPolicy();
  const id = policyId ?? pack.defaultPolicyId;
  return pack.policies.find((policy) => policy.id === id)?.messageKey ?? id;
}

function quantityIn(codes: ReadonlyMap<string, string>, baseUnitId: string, value: string) {
  const unit = codes.get(baseUnitId);
  if (unit === undefined) {
    throw new Error(`Base unit ${baseUnitId} has no unit code.`);
  }
  return { value: plainString(parseDecimal(value)), unit };
}

/**
 * Open request lines needed in the window, overdue ones included, with how much each holds,
 * could hold now, waits on inspection and lacks. The business date is the host's, never read here.
 */
export async function readAllocationBoard(
  reader: InventoryReader,
  ports: Pick<InventoryReadPorts, 'unitCodes'>,
  request: {
    businessDate: string;
    query: unknown;
    allocationPolicy?: (() => AllocationPolicyPack) | undefined;
  },
): Promise<AllocationBoardPage> {
  const { businessDate } = request;
  const parsed = parseQuery(allocationBoardQuerySchema, request.query);
  const afterId = decodeIdCursor(parsed.pageToken);
  return readInScope(reader, async (tx) => {
    const found = await loadBoardLines(tx, {
      businessDate,
      neededWithinDays: windowDays(parsed.window),
      afterId,
      limit: parsed.pageSize + 1,
    });
    const lines = found.slice(0, parsed.pageSize);
    const stock = await loadStockOfLines(tx, lines);
    const codes = await ports.unitCodes(tx, [...new Set(lines.map((line) => line.baseUnitId))]);
    const last = lines[lines.length - 1];
    return allocationBoardPageSchema.parse({
      rows: lines.map((line) => {
        const { need, allocated, waiting, coverage } = coverageOfLine(line, {
          stock,
          today: businessDate,
        });
        return {
          requestLineId: line.lineId,
          materialRequestId: line.requestId,
          number: line.number,
          forDocument:
            line.forDocumentType === null || line.forDocumentCode === null
              ? null
              : { type: line.forDocumentType, code: line.forDocumentCode },
          neededBy: line.neededBy,
          item: { id: line.itemId, code: line.itemCode, name: line.itemName },
          need: quantityIn(codes, line.baseUnitId, need),
          allocated: quantityIn(codes, line.baseUnitId, allocated),
          availableToAllocate: quantityIn(codes, line.baseUnitId, coverage.availableToAllocate),
          waitingOnInspection: quantityIn(codes, line.baseUnitId, waiting),
          gap: quantityIn(codes, line.baseUnitId, coverage.gap),
          coverage: coverage.kind,
          policyName: policyNameOf(line.policyId, request.allocationPolicy),
        };
      }),
      nextPageToken:
        found.length > parsed.pageSize && last !== undefined ? encodeIdCursor(last.lineId) : null,
    });
  });
}
