import { useEffect, useState } from 'react';
import type { ExpectedReceiptChoice } from '@loomtiq/gate/ui';
import { httpPurchasingApi } from '@loomtiq/purchasing/ui';

const EXPECTED_PAGE_SIZE = 50;

/**
 * The expected receipts a vehicle may bring, from the inbound board, each with its newest stop. Null
 * while they load, and none when they cannot be read.
 */
export function useExpectedReceiptChoices() {
  const [choices, setChoices] = useState<readonly ExpectedReceiptChoice[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    const api = httpPurchasingApi();
    void api
      .inboundBoard({ pageSize: EXPECTED_PAGE_SIZE, stage: 'expected' })
      .then((page) => {
        if (cancelled) return;
        setChoices(
          page.rows
            .filter(
              (
                row,
              ): row is typeof row & { expectedReceiptId: string; expectedReceiptNumber: string } =>
                row.expectedReceiptId !== null &&
                row.expectedReceiptNumber !== null &&
                row.expectedReceiptNumber !== '',
            )
            .map((row) => ({
              expectedReceiptId: row.expectedReceiptId,
              expectedReceiptNumber: row.expectedReceiptNumber,
              supplier: { code: row.supplier.code, name: row.supplier.name },
              ...(row.gateStop && { newestStop: row.gateStop }),
            })),
        );
      })
      .catch(() => {
        if (!cancelled) setChoices([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return choices;
}
