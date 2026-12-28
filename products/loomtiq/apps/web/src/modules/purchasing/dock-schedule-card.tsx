import { useEffect, useState } from 'react';
import { DockScheduleCard, type GateApi } from '@loomtiq/gate/ui';
import { todayPlainDate } from '@loomtiq/org/ui';
import type { PurchasingApi } from '@loomtiq/purchasing/ui';
import { useBranchClock } from '@loomtiq/ui';
import type { MenuResponse } from '../../session/menu';
import { useExpectedReceiptChoices } from '../gate/use-expected-receipt-choices';
import { allows } from '../registry';

const UNLOADING_PAGE_SIZE = 50;

/**
 * The expected receipts that are unloading. Read apart from the board on the page, whose rows
 * follow its tab, search and filters. When they cannot be read, a bar says "On the door".
 */
function useUnloadingReceiptIds(purchasing: Pick<PurchasingApi, 'inboundBoard'>) {
  const [receiptIds, setReceiptIds] = useState<readonly string[]>([]);

  useEffect(() => {
    let cancelled = false;
    void purchasing
      .inboundBoard({ pageSize: UNLOADING_PAGE_SIZE, stage: 'unloading' })
      .then((page) => {
        if (cancelled) return;
        setReceiptIds(page.rows.flatMap(({ expectedReceiptId }) => expectedReceiptId ?? []));
      })
      .catch(() => {
        if (!cancelled) setReceiptIds([]);
      });
    return () => {
      cancelled = true;
    };
  }, [purchasing]);

  return receiptIds;
}

interface InboundDockScheduleProps {
  gateApi: GateApi;
  purchasing: Pick<PurchasingApi, 'inboundBoard'>;
  menu: MenuResponse;
}

function ScheduleOfToday({ gateApi, purchasing, menu }: InboundDockScheduleProps) {
  const { timeZone } = useBranchClock();
  const receiptChoices = useExpectedReceiptChoices();
  const unloadingReceiptIds = useUnloadingReceiptIds(purchasing);
  return (
    <DockScheduleCard
      api={gateApi}
      slotDate={todayPlainDate(timeZone)}
      canBook={allows(menu, 'gate.dock-slot.save')}
      canEdit={allows(menu, 'gate.dock-slot.edit')}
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
