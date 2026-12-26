import { useState } from 'react';
import type { GoodsReceiptDetail, PackageIssueReasons } from '@loomtiq/contracts';
import type { MessageKey } from '@loomtiq/i18n';
import type { Reachability } from '@loomtiq/mobile-kit';
import { FieldButton, FieldCard, MessageText, PickRow } from '@loomtiq/mobile-ui';
import { NoticeCard } from '../commands/notice-card';
import type { ReadResult } from '../lookup/use-read';
import type { ReceiptFreshness } from './receive-read';
import type { PackageToFlag, useFlagPackage } from './use-flag-package';

interface FlagControlInput {
  receiptStatus: GoodsReceiptDetail['status'];
  freshness: ReceiptFreshness;
  reasons: ReadResult<PackageIssueReasons>;
  /** The declared package the last scan found. */
  packageInHand: PackageToFlag | undefined;
  connection: Reachability;
  flagging: ReturnType<typeof useFlagPackage>;
}

/** Why the receipt itself takes no flag now. An old receipt may hide a flag that is saved already. */
function receiptOffReason(freshness: ReceiptFreshness): MessageKey | undefined {
  if (freshness.kind === 'reading') return 'floor.receive.off.sending';
  return freshness.kind === 'old' ? 'floor.receive.off.stale' : undefined;
}

function reasonsOffReason(reasons: ReadResult<PackageIssueReasons>): MessageKey | undefined {
  if (reasons.kind === 'loading') return 'floor.receive.flag.off.reasonsLoading';
  if (reasons.kind === 'failed') return 'floor.receive.flag.off.reasonsFailed';
  return reasons.value.rows.length === 0 ? 'floor.receive.flag.off.noReasons' : undefined;
}

/** Why Flag issue is off, or nothing when it may be pressed. */
function flagOffReason(input: FlagControlInput): MessageKey | undefined {
  const { receiptStatus, freshness, reasons, packageInHand, connection, flagging } = input;
  if (flagging.sending) return 'floor.receive.off.sending';
  if (flagging.sendAgain !== undefined) return 'floor.receive.flag.off.unanswered';
  if (receiptStatus !== 'draft') return 'floor.receive.off.notDraft';
  const reasonsOff = reasonsOffReason(reasons);
  if (reasonsOff !== undefined) return reasonsOff;
  if (packageInHand === undefined) return 'floor.receive.flag.off.noPackage';
  if (connection === 'offline') return 'floor.off.needsNetwork';
  return receiptOffReason(freshness);
}

/** Flag issue, and the package it asks a reason for: the one in hand when the button was pressed. */
export function useFlagControl(input: FlagControlInput) {
  const { reasons, packageInHand, flagging, connection } = input;
  const [askedFor, setAskedFor] = useState<PackageToFlag>();
  const offReasonKey = flagOffReason(input);
  const close = () => setAskedFor(undefined);
  return {
    offReasonKey,
    reasons: reasons.kind === 'ready' ? reasons.value.rows : [],
    reasonsFailed: reasons.kind === 'failed',
    askedFor: offReasonKey === undefined ? askedFor : undefined,
    ask: () => setAskedFor(packageInHand),
    close,
    choose: (packageToFlag: PackageToFlag, reasonCode: string) => {
      close();
      flagging.flag(packageToFlag, reasonCode);
    },
    flagNotice: flagging.flagNotice,
    sendAgain: flagging.sending ? undefined : flagging.sendAgain,
    sendAgainOffKey: connection === 'offline' ? ('floor.off.needsNetwork' as const) : undefined,
  };
}

export type FlagControl = ReturnType<typeof useFlagControl>;

/** What the last flag was told, naming its package, and the way to send it again. */
function FlagAnswer({ control }: { control: FlagControl }) {
  const { flagNotice, sendAgain, sendAgainOffKey } = control;
  return (
    <>
      {flagNotice !== undefined && (
        <>
          <MessageText
            messageKey="floor.receive.flag.about"
            values={{ code: flagNotice.packageCode }}
            variant="support"
          />
          <NoticeCard notice={flagNotice.notice} />
        </>
      )}
      {sendAgain !== undefined && (
        <FieldButton
          labelKey="floor.receive.flag.sendAgain"
          onPress={sendAgain}
          offReasonKey={sendAgainOffKey}
        />
      )}
    </>
  );
}

/** What stands above the Flag issue button: the last flag's answer, and the reasons of the pack once it is pressed. */
export function FlagCards({ control, readAgain }: { control: FlagControl; readAgain: () => void }) {
  const { askedFor, reasons, reasonsFailed, choose, close } = control;
  return (
    <>
      <FlagAnswer control={control} />
      {reasonsFailed && <FieldButton labelKey="floor.receive.tryAgain" onPress={readAgain} />}
      {askedFor !== undefined && (
        <FieldCard tone="accent">
          <MessageText
            messageKey="floor.receive.flag.why"
            values={{ code: askedFor.packageCode }}
          />
          {reasons.map(({ code, label }) => (
            <PickRow key={code} text={label} onPress={() => choose(askedFor, code)} />
          ))}
          <FieldButton labelKey="floor.receive.flag.keep" onPress={close} />
        </FieldCard>
      )}
    </>
  );
}
