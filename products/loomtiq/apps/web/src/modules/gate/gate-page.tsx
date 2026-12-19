import { useCallback, useEffect, useState } from 'react';
import { waitingLimits } from '@loomtiq/contracts';
import { LoadingState } from '@loomtiq/ui/form';
import { AccessDenied } from '@loomtiq/ui/shell';
import { GateScreen, httpGateApi, type ExpectedReceiptChoice } from '@loomtiq/gate/ui';
import { httpPurchasingApi } from '@loomtiq/purchasing/ui';
import { useSession } from '../../session/session';
import { allows, allowsScreen } from '../registry';

const EXPECTED_PAGE_SIZE = 50;

function useExpectedReceiptChoices() {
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

/** Route chunk. Gate loads with this page, not with the shell entry. */
export default function GatePage() {
  const session = useSession();
  const [api] = useState(() => httpGateApi());
  const [purchasing] = useState(() => httpPurchasingApi());
  const choices = useExpectedReceiptChoices();
  const menu = session.menu;

  const loadWaiting = useCallback(
    async (expectedReceiptIds: readonly string[]) => {
      if (expectedReceiptIds.length === 0) {
        return [];
      }
      const groups = Array.from(
        { length: Math.ceil(expectedReceiptIds.length / waitingLimits.expectedReceiptsPerReadMax) },
        (_, index) =>
          expectedReceiptIds.slice(
            index * waitingLimits.expectedReceiptsPerReadMax,
            (index + 1) * waitingLimits.expectedReceiptsPerReadMax,
          ),
      );
      const pages = await Promise.all(groups.map((ids) => purchasing.waitingStatus(ids)));
      return pages.flatMap((page) => page.rows);
    },
    [purchasing],
  );

  if (!menu || !allowsScreen(menu, 'gate.visit.view')) {
    return <AccessDenied code="AUTH-005" />;
  }
  if (choices === null) {
    return <LoadingState />;
  }

  return (
    <GateScreen
      api={api}
      expectedReceiptChoices={choices}
      loadWaiting={loadWaiting}
      findGatePass={(code) => purchasing.gatePassByCode(code)}
      canRecordGateIn={allows(menu, 'gate.visit.save')}
      canRecordGateOut={allows(menu, 'gate.visit.edit')}
    />
  );
}
