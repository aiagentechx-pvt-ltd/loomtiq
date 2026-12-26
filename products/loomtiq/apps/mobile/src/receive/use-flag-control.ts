import { useState } from 'react';
import type { GoodsReceiptDetail, PackageIssueReasons } from '@loomtiq/contracts';
import type { MessageKey } from '@loomtiq/i18n';
import type { Reachability } from '@loomtiq/mobile-kit';
import type { ReadResult } from '../lookup/use-read';
import type { ReceiptFreshness } from './receive-read';
import { useFlagPackage, type PackageToFlag, type UnansweredFlags } from './use-flag-package';
import { useFlagPhotos } from './use-flag-photos';
import type { Judgement } from './use-unloading-action';

type IssueReason = PackageIssueReasons['rows'][number];

/** A flag the worker started: its package and reason stay as chosen, whatever is scanned meanwhile. */
export interface StartedFlag {
  packageToFlag: PackageToFlag;
  reason: IssueReason;
}

interface FlagControlInput {
  goodsReceiptId: string;
  unanswered: UnansweredFlags;
  onJudged: (judgement: Judgement) => void;
  receiptStatus: GoodsReceiptDetail['status'];
  freshness: ReceiptFreshness;
  reasons: ReadResult<PackageIssueReasons>;
  /** The declared package the last scan found. */
  packageInHand: PackageToFlag | undefined;
  connection: Reachability;
}

/** Why the delivery takes no flag now. An old receipt may hide a flag that is saved already. */
function deliveryOffReason(input: FlagControlInput): MessageKey | undefined {
  const { receiptStatus, connection, freshness } = input;
  if (receiptStatus !== 'draft') return 'floor.receive.off.notDraft';
  if (connection === 'offline') return 'floor.off.needsNetwork';
  if (freshness.kind === 'reading') return 'floor.receive.off.sending';
  return freshness.kind === 'old' ? 'floor.receive.off.stale' : undefined;
}

function reasonsOffReason(reasons: ReadResult<PackageIssueReasons>): MessageKey | undefined {
  if (reasons.kind === 'loading') return 'floor.receive.flag.off.reasonsLoading';
  if (reasons.kind === 'failed') return 'floor.receive.flag.off.reasonsFailed';
  return reasons.value.rows.length === 0 ? 'floor.receive.flag.off.noReasons' : undefined;
}

/** Why a flag that is on its way, has no answer or is not finished keeps the next one from starting. */
function earlierFlagOffReason(
  flagging: ReturnType<typeof useFlagPackage>,
  started: StartedFlag | undefined,
): MessageKey | undefined {
  if (flagging.sending) return 'floor.receive.off.sending';
  if (flagging.sendAgain !== undefined) return 'floor.receive.flag.off.unanswered';
  return started === undefined ? undefined : 'floor.receive.flag.off.started';
}

/** The flag the worker started, its photos and the camera for them. */
function useStartedFlag() {
  const [started, setStarted] = useState<StartedFlag>();
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraRefused, setCameraRefused] = useState(false);
  const photos = useFlagPhotos();
  return {
    flag: started,
    photos,
    cameraOpen,
    cameraRefused,
    start: setStarted,
    clear: () => {
      setStarted(undefined);
      setCameraRefused(false);
      photos.clear();
    },
    openCamera: () => {
      setCameraRefused(false);
      setCameraOpen(true);
    },
    closeCamera: () => setCameraOpen(false),
    refuseCamera: () => {
      setCameraOpen(false);
      setCameraRefused(true);
    },
  };
}

/**
 * Flag issue, from the package in hand when it was pressed to the server's answer. The started flag
 * and its photos stay until the server has the flag, or the worker gives it up.
 */
export function useFlagControl(input: FlagControlInput) {
  const { goodsReceiptId, receiptStatus, unanswered, onJudged } = input;
  const { reasons, packageInHand, connection } = input;
  const [askedFor, setAskedFor] = useState<PackageToFlag>();
  const startedFlag = useStartedFlag();
  const flagging = useFlagPackage({
    goodsReceiptId,
    unanswered,
    onJudged,
    onSaved: startedFlag.clear,
  });
  const offReasonKey =
    earlierFlagOffReason(flagging, startedFlag.flag) ??
    (receiptStatus === 'draft' ? undefined : 'floor.receive.off.notDraft') ??
    reasonsOffReason(reasons) ??
    (packageInHand === undefined ? 'floor.receive.flag.off.noPackage' : deliveryOffReason(input));
  const closeReasons = () => setAskedFor(undefined);
  return {
    offReasonKey,
    reasons: reasons.kind === 'ready' ? reasons.value.rows : [],
    reasonsFailed: reasons.kind === 'failed',
    askedFor: offReasonKey === undefined ? askedFor : undefined,
    ask: () => setAskedFor(packageInHand),
    closeReasons,
    choose: (packageToFlag: PackageToFlag, reason: IssueReason) => {
      closeReasons();
      flagging.clearNotice();
      startedFlag.start({ packageToFlag, reason });
    },
    startedFlag: {
      ...startedFlag,
      // A flag with no answer may be saved: only that one can be sent, so its card waits unseen.
      flag: flagging.sendAgain === undefined ? startedFlag.flag : undefined,
      giveUp: () => {
        flagging.clearNotice();
        startedFlag.clear();
      },
    },
    sending: flagging.sending,
    sendOffKey: deliveryOffReason(input),
    send: ({ packageToFlag, reason }: StartedFlag) =>
      flagging.flag({
        packageToFlag,
        reasonCode: reason.code,
        uploadPhotos: startedFlag.photos.uploadAll,
      }),
    flagNotice: flagging.flagNotice,
    sendAgain: flagging.sending ? undefined : flagging.sendAgain,
    sendAgainOffKey: connection === 'offline' ? ('floor.off.needsNetwork' as const) : undefined,
  };
}

export type FlagControl = ReturnType<typeof useFlagControl>;
