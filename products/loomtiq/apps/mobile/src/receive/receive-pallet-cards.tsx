import type { MessageKey } from '@loomtiq/i18n';
import {
  ButtonRow,
  DataText,
  FieldButton,
  FieldCard,
  MessageText,
  PickRow,
  SplitRow,
  StatusTag,
} from '@loomtiq/mobile-ui';
import type { PalletInHand } from './receive-pallets';
import type { PackageTypeRow } from './receive-read';

const NO_VALUE = '—';

interface PalletRowProps {
  inHand: PalletInHand | undefined;
  unitCount: number;
  /** Why recording is off, when it is. */
  offReasonKey: MessageKey | undefined;
  takeAnother: () => void;
  startBatch: () => void;
  batchOffKey: MessageKey | undefined;
  /** Present when the branch date could not be read: reading it again is the way out. */
  readAgain: (() => void) | undefined;
}

/** The "Current pallet" row of the progress card: its code and count, and what to do next. */
export function PalletRow({
  inHand,
  unitCount,
  offReasonKey,
  takeAnother,
  startBatch,
  batchOffKey,
  readAgain,
}: PalletRowProps) {
  return (
    <>
      <SplitRow
        left={
          inHand === undefined ? (
            <>
              <MessageText messageKey="floor.receive.currentPallet" />
              <DataText text={NO_VALUE} />
            </>
          ) : (
            <MessageText
              messageKey="floor.receive.currentPalletIs"
              values={{ code: inHand.code }}
            />
          )
        }
        right={
          inHand === undefined ? undefined : (
            <StatusTag
              tone="blue"
              labelKey="floor.receive.palletCount"
              values={{ count: unitCount }}
            />
          )
        }
      />
      {offReasonKey !== undefined && <MessageText messageKey={offReasonKey} variant="support" />}
      {offReasonKey !== undefined && readAgain !== undefined && (
        <FieldButton labelKey="floor.receive.tryAgain" onPress={readAgain} />
      )}
      {offReasonKey === undefined && inHand === undefined && (
        <MessageText messageKey="floor.receive.scanPallet" variant="support" />
      )}
      {offReasonKey === undefined && inHand !== undefined && (
        <>
          <FieldButton
            labelKey="floor.receive.batch.open"
            onPress={startBatch}
            offReasonKey={batchOffKey}
          />
          <FieldButton labelKey="floor.receive.takeAnother" onPress={takeAnother} />
        </>
      )}
    </>
  );
}

/** A new pallet whose type the pack leaves open: the worker picks it once. */
export function PalletTypeCard({
  code,
  types,
  choose,
}: {
  code: string;
  types: readonly PackageTypeRow[];
  choose: (typeKey: string) => void;
}) {
  return (
    <FieldCard tone="accent">
      <MessageText messageKey="floor.receive.pickPalletType" values={{ code }} />
      {types.map((type) => (
        <PickRow key={type.typeKey} text={type.label} onPress={() => choose(type.typeKey)} />
      ))}
    </FieldCard>
  );
}

/** The question before a pallet is closed: it is not reopened. */
export function CloseAskCard({
  pallet,
  count,
  close,
  keepOpen,
}: {
  pallet: string;
  count: number;
  close: () => void;
  keepOpen: () => void;
}) {
  return (
    <FieldCard tone="warning">
      <MessageText messageKey="floor.receive.closeAsk" values={{ pallet, count }} />
      <FieldButton labelKey="floor.receive.closeYes" tone="primary" onPress={close} />
      <FieldButton labelKey="floor.receive.keepOpen" onPress={keepOpen} />
    </FieldCard>
  );
}

export function PalletClosedCard({ pallet, count }: { pallet: string; count: number }) {
  return (
    <FieldCard tone="ok">
      <MessageText messageKey="floor.receive.palletClosed" values={{ pallet, count }} />
    </FieldCard>
  );
}

/** Why Close pallet is off: recording is off, a send is on its way or has no answer, or there is nothing on a pallet to close. */
export function closeOffReason({
  offReasonKey,
  sending,
  inHand,
  unitCount,
  sendAgain,
}: {
  offReasonKey: MessageKey | undefined;
  sending: boolean;
  /** Present while a send has no answer: nothing else may be sent. */
  sendAgain: (() => void) | undefined;
  inHand: PalletInHand | undefined;
  unitCount: number;
}): MessageKey | undefined {
  if (offReasonKey !== undefined) return offReasonKey;
  if (sending) return 'floor.receive.off.sending';
  if (sendAgain !== undefined) return 'floor.receive.locked';
  if (inHand === undefined) return 'floor.receive.off.noPalletInHand';
  return unitCount === 0 ? 'floor.receive.off.palletEmpty' : undefined;
}

/** Flag issue and Close pallet. */
export function ReceiveButtons({
  flagOffKey,
  askToFlag,
  closeOffKey,
  askToClose,
}: {
  flagOffKey: MessageKey | undefined;
  askToFlag: () => void;
  closeOffKey: MessageKey | undefined;
  askToClose: () => void;
}) {
  return (
    <ButtonRow>
      <FieldButton
        labelKey="floor.receive.flagIssue"
        onPress={askToFlag}
        offReasonKey={flagOffKey}
      />
      <FieldButton
        labelKey="floor.receive.closePallet"
        onPress={askToClose}
        offReasonKey={closeOffKey}
      />
    </ButtonRow>
  );
}
