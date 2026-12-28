import { useCallback, useEffect, useState } from 'react';
import { waitingLimits, type InboundStage } from '@loomtiq/contracts';
import { LoadingState } from '@loomtiq/ui/form';
import { AccessDenied } from '@loomtiq/ui/shell';
import { GateScreen, httpGateApi, type ExpectedReceiptChoice } from '@loomtiq/gate/ui';
import { httpPurchasingApi } from '@loomtiq/purchasing/ui';
import { useSession } from '../../session/session';
import { usePostingState } from '../integration/posting-state';
import { allows, allowsScreen } from '../registry';
import { useWeightUnits } from '../weight-units';

const EXPECTED_PAGE_SIZE = 50;
/** A vehicle may bring a whole delivery, or the rest of one that came in part. */
const STAGES_AT_THE_GATE: InboundStage[] = ['expected', 'part_received'];

function useExpectedReceiptChoices() {
  const [choices, setChoices] = useState<readonly ExpectedReceiptChoice[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    const api = httpPurchasingApi();
    void api
      .inboundBoard({ pageSize: EXPECTED_PAGE_SIZE, stages: STAGES_AT_THE_GATE })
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
  const { load: weightUnitsLoad, retry: retryWeightUnits } = useWeightUnits();
  const menu = session.menu;
  const { postings, onOpenPostings } = usePostingState(menu);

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
  if (choices === null || weightUnitsLoad.kind === 'loading') {
    return <LoadingState />;
  }

  return (
    <GateScreen
      api={api}
      expectedReceiptChoices={choices}
      loadWaiting={loadWaiting}
      uploadPhoto={(file) => purchasing.uploadPhoto(file)}
      weightUnits={
        weightUnitsLoad.kind === 'ready'
          ? weightUnitsLoad.units.map(({ code, name }) => ({ value: code, label: name }))
          : undefined
      }
      weightUnitsFailed={
        weightUnitsLoad.kind === 'failed' ? { onRetry: retryWeightUnits } : undefined
      }
      findGatePass={(code) => purchasing.gatePassByCode(code)}
      postings={postings}
      onOpenPostings={onOpenPostings}
      canRecordGateIn={allows(menu, 'gate.visit.save')}
      canRecordGateOut={allows(menu, 'gate.visit.edit')}
    />
  );
}
