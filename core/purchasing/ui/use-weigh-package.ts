import { useRef, useState } from 'react';
import {
  recordPackageWeightSchema,
  type PackageWeightResult,
  type RecordPackageWeightInput,
} from '@loomtiq/contracts';
import {
  branchPlainDate,
  useHeldCommand,
  useIntentCommandId,
  type HeldCommandOffer,
} from '@loomtiq/ui/form';
import { useBranchClock } from '@loomtiq/ui/shell';
import type { ReceivedPackageRow } from './package-weight-row';
import type { PurchasingReceivingApi } from './purchasing-read-api';

export interface WeighPackage {
  /** The refusal of the last weighing, with the package it belongs to. */
  failed: { packageId: string; message: string } | null;
  /** The last weighing the server took, for the scan strip. */
  last: { packageId: string; packageCode: string; result: PackageWeightResult['result'] } | null;
  /** The weighing whose result is not known. Until it is, no other package can be weighed. */
  held: RecordPackageWeightInput | null;
  /** The held weighing when it was sent before the screen opened, or one too old to send again. */
  offer: HeldCommandOffer | null;
  isBusy: boolean;
  /** Sends the held weighing again when there is one, else the weight typed. */
  weigh: (row: ReceivedPackageRow, weight: string, reasonCode: string | null) => Promise<boolean>;
  sendHeld: () => Promise<boolean>;
  dropOffer: () => void;
}

interface WeighPackageArgs {
  api: PurchasingReceivingApi;
  /** Null until the draft exists; nothing is sent before that. */
  goodsReceiptId: string | null;
  rows: readonly ReceivedPackageRow[];
  /** Called after the server took the weighing. */
  onRecorded: () => void;
}

/** Sends one weighing command, and holds it while its result is not known. */
function useSendWeighing({ api, goodsReceiptId, rows, onRecorded }: WeighPackageArgs) {
  const { held, offer, send, dropOffer, notJudgedWords } = useHeldCommand(
    goodsReceiptId === null
      ? undefined
      : { place: `purchasing.weighing:${goodsReceiptId}`, schema: recordPackageWeightSchema },
  );
  const sending = useRef(false);
  const [isBusy, setIsBusy] = useState(false);
  const [failed, setFailed] = useState<WeighPackage['failed']>(null);
  const [last, setLast] = useState<WeighPackage['last']>(null);

  async function sendWeighing(command: RecordPackageWeightInput): Promise<boolean> {
    if (sending.current) {
      return false;
    }
    sending.current = true;
    setIsBusy(true);
    const { packageId } = command;
    try {
      const result = await send(command, (sent) => api.recordPackageWeight(sent));
      if (!result.ok) {
        setFailed({ packageId, message: result.failure.message });
        return false;
      }
      setFailed(null);
      const weighed = rows.find((row) => row.packageId === packageId);
      // A held weighing can be sent again before the packages have loaded.
      if (weighed !== undefined) {
        const { packageCode } = weighed;
        setLast({ packageId, packageCode, result: result.weighing.result });
      }
      onRecorded();
      return true;
    } catch (error) {
      setFailed({ packageId, message: notJudgedWords(error) });
      return false;
    } finally {
      sending.current = false;
      setIsBusy(false);
    }
  }

  function drop() {
    dropOffer();
    setFailed(null);
  }

  return { failed, last, held, offer, isBusy, sendWeighing, dropOffer: drop };
}

/**
 * Sends one weighing in the package's declared unit. Each weight and reason is one intent: a
 * retry of it keeps its command id, a changed weight or a chosen reason gets a new one.
 */
export function useWeighPackage(args: WeighPackageArgs): WeighPackage {
  const { goodsReceiptId } = args;
  const { timeZone } = useBranchClock();
  const ids = useIntentCommandId();
  const { sendWeighing, ...weighing } = useSendWeighing(args);
  const { held } = weighing;

  async function sendIntent(command: RecordPackageWeightInput) {
    const isRecorded = await sendWeighing(command);
    if (isRecorded) {
      ids.finish();
    }
    return isRecorded;
  }

  async function weigh(row: ReceivedPackageRow, typedWeight: string, reasonCode: string | null) {
    if (held !== null) {
      return sendIntent(held);
    }
    const declared = row.declaredGrossWeight;
    const weight = typedWeight.trim();
    if (goodsReceiptId === null || declared === null || weight === '') {
      return false;
    }
    return sendIntent({
      commandId: ids.commandIdFor(`${row.packageId}:${weight}:${reasonCode ?? ''}`),
      businessDate: branchPlainDate(new Date(), timeZone),
      goodsReceiptId,
      packageId: row.packageId,
      grossWeight: { value: weight, unit: declared.unit },
      reasonCode,
    });
  }

  async function sendHeld() {
    if (held === null) {
      return false;
    }
    return sendIntent(held);
  }

  return { ...weighing, weigh, sendHeld };
}
