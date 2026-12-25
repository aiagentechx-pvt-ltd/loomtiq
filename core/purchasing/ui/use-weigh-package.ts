import { useState } from 'react';
import {
  recordPackageWeightSchema,
  type PackageWeightResult,
  type RecordPackageWeightInput,
} from '@loomtiq/contracts';
import { branchPlainDate } from '@loomtiq/ui/form';
import { useBranchClock } from '@loomtiq/ui/shell';
import type { ReceivedPackageRow } from './package-weight-row';
import type { PurchasingReceivingApi } from './purchasing-read-api';
import { usePackageCommand, type PackageCommandState } from './use-package-command';

export interface WeighPackage extends PackageCommandState<RecordPackageWeightInput> {
  /** The last weighing the server took, for the scan strip. */
  last: { packageId: string; packageCode: string; result: PackageWeightResult['result'] } | null;
  /** Sends the held weighing again when there is one, else the weight typed. */
  weigh: (row: ReceivedPackageRow, weight: string, reasonCode: string | null) => Promise<boolean>;
  sendHeld: () => Promise<boolean>;
}

interface WeighPackageArgs {
  api: PurchasingReceivingApi;
  /** Null until the draft exists; nothing is sent before that. */
  goodsReceiptId: string | null;
  rows: readonly ReceivedPackageRow[];
  /** Called after the server took the weighing. */
  onRecorded: () => void;
}

/**
 * Sends one weighing in the package's declared unit. Each weight and reason is one intent: a
 * retry of it keeps its command id, a changed weight or a chosen reason gets a new one.
 */
export function useWeighPackage(args: WeighPackageArgs): WeighPackage {
  const { api, goodsReceiptId, rows, onRecorded } = args;
  const { timeZone } = useBranchClock();
  const [last, setLast] = useState<WeighPackage['last']>(null);
  const { sendCommand, commandIdFor, ...command } = usePackageCommand({
    place:
      goodsReceiptId === null
        ? undefined
        : { place: `purchasing.weighing:${goodsReceiptId}`, schema: recordPackageWeightSchema },
    post: (weighing: RecordPackageWeightInput) => api.recordPackageWeight(weighing),
    onSaved: ({ packageId }, saved) => {
      const weighed = rows.find((row) => row.packageId === packageId);
      // A held weighing can be sent again before the packages have loaded.
      if (weighed !== undefined) {
        setLast({ packageId, packageCode: weighed.packageCode, result: saved.weighing.result });
      }
      onRecorded();
    },
  });

  const { failed, held, offer, isBusy, dropOffer, sendHeld } = command;

  async function weigh(row: ReceivedPackageRow, typedWeight: string, reasonCode: string | null) {
    if (held !== null) {
      return sendHeld();
    }
    const declared = row.declaredGrossWeight;
    const weight = typedWeight.trim();
    if (goodsReceiptId === null || declared === null || weight === '') {
      return false;
    }
    return sendCommand({
      commandId: commandIdFor(`${row.packageId}:${weight}:${reasonCode ?? ''}`),
      businessDate: branchPlainDate(new Date(), timeZone),
      goodsReceiptId,
      packageId: row.packageId,
      grossWeight: { value: weight, unit: declared.unit },
      reasonCode,
    });
  }

  return { failed, last, held, offer, isBusy, weigh, sendHeld, dropOffer };
}
