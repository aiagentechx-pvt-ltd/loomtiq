import { useCallback, useRef } from 'react';
import type { InboundBoardRow, InboundStage } from '@loomtiq/contracts';
import { useRefreshWhileVisible, type ExpectedReceiptChoice } from '@loomtiq/gate/ui';
import type { PurchasingApi } from '@loomtiq/purchasing/ui';
import { useLatestRead } from '../use-latest-read';

const EXPECTED_PAGE_SIZE = 50;
/** A vehicle may bring a whole delivery, or the rest of one that came in part. */
const STAGES_AT_THE_GATE: InboundStage[] = ['expected', 'part_received'];
const noChoices: readonly ExpectedReceiptChoice[] = [];

function choicesOf(rows: readonly InboundBoardRow[]): ExpectedReceiptChoice[] {
  return rows
    .filter(
      (row): row is typeof row & { expectedReceiptId: string; expectedReceiptNumber: string } =>
        row.expectedReceiptId !== null &&
        row.expectedReceiptNumber !== null &&
        row.expectedReceiptNumber !== '',
    )
    .map((row) => ({
      expectedReceiptId: row.expectedReceiptId,
      expectedReceiptNumber: row.expectedReceiptNumber,
      supplier: { code: row.supplier.code, name: row.supplier.name },
      ...(row.gateStop && { newestStop: row.gateStop }),
    }));
}

/**
 * The expected receipts a vehicle may bring, from the inbound board, each with its newest stop.
 * Null while they load, and none when they cannot be read. They are read again every minute while
 * the page is visible, so a new receipt and a new stop show. A person who may not choose one gets
 * none, and nothing is asked.
 */
export function useExpectedReceiptChoices(
  purchasing: Pick<PurchasingApi, 'inboundBoard'>,
  canChoose: boolean,
) {
  /** A receipt that is no longer expected stays, so one that is picked can still be taken off. */
  const offered = useRef(noChoices);

  const read = useCallback(async () => {
    if (!canChoose) return noChoices;
    const board = await purchasing.inboundBoard({
      pageSize: EXPECTED_PAGE_SIZE,
      stages: STAGES_AT_THE_GATE,
    });
    const expected = choicesOf(board.rows);
    const expectedIds = new Set(expected.map((choice) => choice.expectedReceiptId));
    offered.current = [
      ...expected,
      ...offered.current.filter((choice) => !expectedIds.has(choice.expectedReceiptId)),
    ];
    return offered.current;
  }, [purchasing, canChoose]);

  const { value, refresh } = useLatestRead(read, noChoices);
  useRefreshWhileVisible(refresh);
  return value;
}
