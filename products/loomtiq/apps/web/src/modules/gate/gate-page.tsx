import { useCallback, useState } from 'react';
import { waitingLimits } from '@loomtiq/contracts';
import { LoadingState } from '@loomtiq/ui/form';
import { AccessDenied } from '@loomtiq/ui/shell';
import { GateScreen, httpGateApi } from '@loomtiq/gate/ui';
import { httpPurchasingApi, type PurchasingApi } from '@loomtiq/purchasing/ui';
import { useSession } from '../../session/session';
import { usePostingState } from '../integration/posting-state';
import { allows, allowsScreen } from '../registry';
import { useWeightUnits } from '../weight-units';
import { useActiveDoors } from './use-active-doors';
import { useExpectedReceiptChoices } from './use-expected-receipt-choices';
import { useStopReasons } from './use-stop-reasons';

/** Reads the wait of any number of expected receipts, in groups of the size one read takes. */
function useWaitingReads(purchasing: Pick<PurchasingApi, 'waitingStatus'>) {
  return useCallback(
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
}

/** Route chunk. Gate loads with this page, not with the shell entry. */
export default function GatePage() {
  const session = useSession();
  const [api] = useState(() => httpGateApi());
  const [purchasing] = useState(() => httpPurchasingApi());
  const loadWaiting = useWaitingReads(purchasing);
  const choices = useExpectedReceiptChoices(purchasing, true);
  const { load: weightUnitsLoad, retry: retryWeightUnits } = useWeightUnits();
  const menu = session.menu;
  const { postings, onOpenPostings } = usePostingState(menu);
  const canViewStops = allows(menu, 'gate.stop.view');
  const { stopReasons, stopReasonsFailed } = useStopReasons(api, canViewStops);
  const canViewDoors = allows(menu, 'gate.dock-door.view');
  const { doors, hasDoorsReadFailed, refreshDoors } = useActiveDoors(api, canViewDoors);

  if (!menu || !allowsScreen(menu, 'gate.visit.view')) {
    return <AccessDenied code="AUTH-005" />;
  }
  const isLoading = choices === null || stopReasons === null || doors === null;
  if (isLoading || weightUnitsLoad.kind === 'loading') {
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
      stopReasons={stopReasons}
      stopReasonsFailed={stopReasonsFailed}
      canViewStops={canViewStops}
      // Without the key the reasons are not asked for, and nobody can stop a vehicle without one.
      canHold={canViewStops && allows(menu, 'gate.stop.save')}
      canTurnAway={canViewStops && allows(menu, 'gate.stop.edit')}
      dockDoors={canViewDoors ? doors : undefined}
      hasDoorsReadFailed={hasDoorsReadFailed}
      canAssignDoor={allows(menu, 'gate.visit.edit')}
      onRefreshDoors={refreshDoors}
    />
  );
}
