import { useCallback, useState } from 'react';
import { DockScheduleCard, useRefreshWhileVisible, type GateApi } from '@loomtiq/gate/ui';
import { todayPlainDate } from '@loomtiq/org/ui';
import type { PurchasingApi } from '@loomtiq/purchasing/ui';
import { useBranchClock } from '@loomtiq/ui';
import type { MenuResponse } from '../../session/menu';
import { useExpectedReceiptChoices } from '../gate/use-expected-receipt-choices';
import { allows } from '../registry';
import { useLatestRead } from '../use-latest-read';

/** One page only: a vehicle whose receipt is past it shows "On the door". */
const UNLOADING_PAGE_SIZE = 50;
const noReceipts: readonly string[] = [];

/**
 * The expected receipts that are unloading. Read apart from the board on the page, whose rows
 * follow its tab, search and filters. When they cannot be read, a bar says "On the door".
 */
function useUnloadingReceiptIds(purchasing: Pick<PurchasingApi, 'inboundBoard'>) {
  const read = useCallback(async () => {
    const board = await purchasing.inboundBoard({
      pageSize: UNLOADING_PAGE_SIZE,
      stage: 'unloading',
    });
    return board.rows.flatMap(({ expectedReceiptId }) => expectedReceiptId ?? []);
  }, [purchasing]);
  const { value, refresh } = useLatestRead(read, noReceipts);
  useRefreshWhileVisible(refresh);
  return value ?? noReceipts;
}

/** The date at the branch, also after midnight on a page that stays open. */
function useBranchToday(): string {
  const { timeZone } = useBranchClock();
  const [today, setToday] = useState(() => todayPlainDate(timeZone));
  useRefreshWhileVisible(useCallback(() => setToday(todayPlainDate(timeZone)), [timeZone]));
  return today;
}

interface InboundDockScheduleProps {
  gateApi: GateApi;
  purchasing: Pick<PurchasingApi, 'inboundBoard'>;
  menu: MenuResponse;
}

function ScheduleOfToday({ gateApi, purchasing, menu }: InboundDockScheduleProps) {
  const canBook = allows(menu, 'gate.dock-slot.save');
  const canEdit = allows(menu, 'gate.dock-slot.edit');
  const slotDate = useBranchToday();
  const receiptChoices = useExpectedReceiptChoices(purchasing, canBook || canEdit);
  const unloadingReceiptIds = useUnloadingReceiptIds(purchasing);
  return (
    <DockScheduleCard
      api={gateApi}
      slotDate={slotDate}
      // Not before the receipts are read: a drawer without them would look as if there are none.
      canBook={canBook && receiptChoices !== null}
      canEdit={canEdit}
      canCancel={allows(menu, 'gate.dock-slot.cancel')}
      receiptChoices={receiptChoices ?? []}
      unloadingReceiptIds={unloadingReceiptIds}
    />
  );
}

/** The dock schedule of the branch for today. A person who may not view it sees no card. */
export function InboundDockSchedule(props: InboundDockScheduleProps) {
  return allows(props.menu, 'gate.dock-slot.view') ? <ScheduleOfToday {...props} /> : null;
}
