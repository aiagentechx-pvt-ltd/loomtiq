import { useRef, useState } from 'react';
import type { PackageWeightResult } from '@loomtiq/contracts';
import { branchPlainDate, useIntentCommandId } from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import type { ReceivedPackageRow } from './package-weight-row';
import type { PurchasingReceivingApi } from './purchasing-read-api';

export interface WeighPackage {
  /** The refusal of the last weighing, with the package it belongs to. */
  failed: { packageId: string; message: string } | null;
  /** The last weighing the server took, for the scan strip. */
  last: { packageId: string; packageCode: string; result: PackageWeightResult['result'] } | null;
  weigh: (row: ReceivedPackageRow, weight: string, reasonCode: string | null) => Promise<boolean>;
}

/**
 * Sends one weighing in the package's declared unit. Each weight and reason is one intent: a
 * retry of it keeps its command id, a changed weight or a chosen reason gets a new one.
 */
export function useWeighPackage(args: {
  api: PurchasingReceivingApi;
  /** Null until the draft exists; nothing is sent before that. */
  goodsReceiptId: string | null;
  /** Called after the server took the weighing. */
  onRecorded: () => void;
}): WeighPackage {
  const t = useMessages();
  const { timeZone } = useBranchClock();
  const ids = useIntentCommandId();
  const sending = useRef(false);
  const [failed, setFailed] = useState<WeighPackage['failed']>(null);
  const [last, setLast] = useState<WeighPackage['last']>(null);

  async function send(row: ReceivedPackageRow, weight: string, reasonCode: string | null) {
    const declared = row.declaredGrossWeight;
    const { goodsReceiptId } = args;
    if (goodsReceiptId === null || declared === null || weight === '' || sending.current) {
      return false;
    }
    sending.current = true;
    const key = `${row.packageId}:${weight}:${reasonCode ?? ''}`;
    try {
      const result = await args.api.recordPackageWeight({
        commandId: ids.commandIdFor(key),
        businessDate: branchPlainDate(new Date(), timeZone),
        goodsReceiptId,
        packageId: row.packageId,
        grossWeight: { value: weight, unit: declared.unit },
        reasonCode,
      });
      if (!result.ok) {
        setFailed({ packageId: row.packageId, message: result.failure.message });
        return false;
      }
      ids.finish();
      setFailed(null);
      setLast({
        packageId: row.packageId,
        packageCode: row.packageCode,
        result: result.weighing.result,
      });
      args.onRecorded();
      return true;
    } catch {
      setFailed({ packageId: row.packageId, message: t('purchasing.packages.weigh.failed') });
      return false;
    } finally {
      sending.current = false;
    }
  }

  return { failed, last, weigh: (row, weight, reasonCode) => send(row, weight.trim(), reasonCode) };
}
