import { useRef, useState, type ReactNode } from 'react';
import { FieldButton, FieldCard, FloorFrame, MessageText, useMobileUi } from '@loomtiq/mobile-ui';
import { useMinuteClock } from '../clock/use-minute-clock';
import { NoticeCard } from '../commands/notice-card';
import { useWhenConnectionReturns } from '../connection/use-when-connection-returns';
import type { ScreenProps } from '../navigation/routes';
import { useBusinessDate } from '../putaway/putaway-queue';
import { FieldScanDock } from '../scan/scan-handling';
import { FlagCards } from './flag-package';
import {
  FlaggedPackagesCard,
  NotKeptInUnitsNotice,
  NotOnDeliveryCard,
  PackageFoundCard,
  ProgressCard,
  TurnedOffSlots,
} from './receive-cards';
import { ReceiveBatch } from './receive-batch';
import { PauseReasons, useUnloadingControl } from './receive-control';
import { failedForNetwork, readFailureKey, rereadFailureKey } from './receive-notices';
import {
  CloseAskCard,
  PalletClosedCard,
  PalletRow,
  PalletTypeCard,
  ReceiveButtons,
  closeOffReason,
} from './receive-pallet-cards';
import { packagesKeptInUnits, progressByType } from './receive-packages';
import { isReadFailure } from './receive-pallets';
import { useDelivery, type DeliveryLoad } from './receive-read';
import { useFlagControl, type FlagControl } from './use-flag-control';
import type { UnansweredFlags } from './use-flag-package';
import { useReceiveScans } from './use-receive-scans';
import { useReceivedUnits } from './use-received-units';
import type { UnansweredScans } from './use-scan-sends';
import { useUnloadingAction, type Judgement, type UnansweredSends } from './use-unloading-action';
import { useWorkedClock } from './use-worked-clock';

type Ready = Extract<DeliveryLoad, { kind: 'ready' }>;
type Frame = Pick<ScreenProps, 'back' | 'connection' | 'device'>;
type Action = ReturnType<typeof useUnloadingAction>;

const NO_VALUE = '—';

/** The clock and the unit of the status strip. */
function usePlaceText({ device }: Frame): string {
  const { t } = useMobileUi();
  return t('floor.frame.status', { time: useMinuteClock(), unit: device.deviceUnitCode });
}

/** The frame the screen has before the delivery is read, and when it cannot be. */
function ReceiveFrame({ frame, children }: { frame: Frame; children: ReactNode }) {
  const placeText = usePlaceText(frame);
  return (
    <FloorFrame
      titleKey="floor.home.receive"
      placeText={placeText}
      connection={frame.connection}
      leading={{ kind: 'back', onPress: frame.back }}
    >
      {children}
    </FloorFrame>
  );
}

interface DeliveryProps {
  frame: Frame;
  delivery: Ready;
  action: Action;
  /** Counts the receipt's reads: the units, pallets and branch date are read with it. */
  readRound: number;
  unansweredScans: UnansweredScans;
  unansweredFlags: UnansweredFlags;
  /** Whether the last send was applied by the server: it decides what a failed re-read says. */
  actionSaved: boolean;
  /** A send was answered, either way: the receipt is read again and `actionSaved` follows. */
  onJudged: (judgement: Judgement) => void;
  readReceiptAgain: () => void;
}

/** The receipt on show could not be read again: it may be old, and a press reads it again. */
function OldReceiptCard({
  freshness,
  actionSaved,
  readReceiptAgain,
}: {
  freshness: Ready['freshness'];
  actionSaved: boolean;
  readReceiptAgain: () => void;
}) {
  if (freshness.kind !== 'old') return null;
  return (
    <FieldCard tone="error">
      <MessageText messageKey={rereadFailureKey(freshness.error, actionSaved)} />
      <FieldButton labelKey="floor.receive.tryAgain" onPress={readReceiptAgain} />
    </FieldCard>
  );
}

/** What the last scan's send was told, and the way to send it again while it has no answer. */
function ScanAnswer({ scans }: { scans: ReturnType<typeof useReceiveScans> }) {
  const { notice, sendAgain, sending } = scans;
  return (
    <>
      {notice !== undefined && <NoticeCard notice={notice} />}
      {sendAgain !== undefined && !sending && (
        <FieldButton labelKey="floor.receive.sendAgain" onPress={sendAgain} />
      )}
    </>
  );
}

/** What the last scan found: the declared package, "not on this delivery", or a refused camera. */
function ScanCards({ scans }: { scans: ReturnType<typeof useReceiveScans> }) {
  const { scan, cameraRefused, recordedOn } = scans;
  const onPallet =
    recordedOn?.packageId === scan?.found?.packageId ? recordedOn?.palletCode : undefined;
  return (
    <>
      {scan?.found !== undefined && <PackageFoundCard row={scan.found} palletCode={onPallet} />}
      {scan !== undefined && scan.found === undefined && <NotOnDeliveryCard code={scan.code} />}
      {cameraRefused && (
        <FieldCard tone="error">
          <MessageText messageKey="floor.dock.device.cameraRefused" />
        </FieldCard>
      )}
    </>
  );
}

/** Why Pause or Resume is off, the reasons a pause asks for, and what the last send said. */
function ControlCards({
  control,
  action,
}: {
  control: ReturnType<typeof useUnloadingControl>;
  action: Action;
}) {
  return (
    <>
      {control.offReasonKey !== undefined && (
        <MessageText messageKey={control.offReasonKey} variant="support" />
      )}
      {control.asking && (
        <PauseReasons
          choose={control.choose}
          typedReason={control.typedReason}
          keepUnloading={control.keepUnloading}
        />
      )}
      {action.notice !== undefined && <NoticeCard notice={action.notice} />}
    </>
  );
}

interface ScansInput {
  delivery: Ready;
  readRound: number;
  unansweredScans: UnansweredScans;
  frame: Frame;
  onJudged: (judgement: Judgement) => void;
}

/** The scans of one delivery, with the units, pallets and branch date they need, read again with every round. */
function useDeliveryScans({ delivery, readRound, unansweredScans, frame, onJudged }: ScansInput) {
  const { receipt, packages, typeLabels, packageTypes } = delivery;
  const { businessDate, readDateNow } = useBusinessDate(readRound);
  // The date is also read for each scan, so it can be the only read that the lost connection failed.
  useWhenConnectionReturns(frame.connection, () => {
    if (businessDate.kind === 'failed') void readDateNow();
  });
  return useReceiveScans({
    goodsReceiptId: receipt.id,
    receiptStatus: receipt.status,
    packages: packages.rows,
    packageTypes,
    typeLabels,
    units: useReceivedUnits(receipt.id, readRound),
    businessDate,
    readDateNow,
    connection: frame.connection,
    unanswered: unansweredScans,
    readAgain: onJudged,
  });
}

interface DeliveryFlagInput {
  delivery: Ready;
  frame: Frame;
  unanswered: UnansweredFlags;
  scans: ReturnType<typeof useReceiveScans>;
  onJudged: (judgement: Judgement) => void;
}

/**
 * Flagging the package that the last scan found. Even a refused scan may mean that another package
 * is in hand, so the reasons close with every scan. A started flag names its own package and stays.
 */
function useDeliveryFlag({ delivery, frame, unanswered, scans, onJudged }: DeliveryFlagInput) {
  const { receipt, freshness, issueReasons } = delivery;
  const control = useFlagControl({
    goodsReceiptId: receipt.id,
    unanswered,
    onJudged,
    receiptStatus: receipt.status,
    freshness,
    reasons: issueReasons,
    packageInHand: scans.scan?.found,
    connection: frame.connection,
  });
  const handleScan = (code: string) => {
    control.closeReasons();
    scans.handleScan(code);
  };
  return { control, handleScan };
}

interface CardsProps {
  delivery: Ready;
  scans: ReturnType<typeof useReceiveScans>;
  flag: FlagControl;
  readReceiptAgain: () => void;
}

/** Progress and the pallet in hand, what the scans asked or answered, the flagged packages, the turned-off slots and the two buttons. */
function ReceiveCards({ delivery, scans, flag, readReceiptAgain }: CardsProps) {
  const { receipt, packages, typeLabels } = delivery;
  return (
    <>
      <NotKeptInUnitsNotice declared={packages.rows} />
      <ProgressCard
        rows={progressByType(
          receipt.lines.flatMap((line) => line.units),
          packagesKeptInUnits(packages.rows),
          typeLabels,
        )}
      >
        <PalletRow
          inHand={scans.inHand}
          unitCount={scans.unitCount}
          offReasonKey={scans.offReasonKey}
          takeAnother={scans.takeAnother}
          startBatch={scans.startBatch}
          batchOffKey={scans.batchOffKey}
          readAgain={isReadFailure(scans.offReasonKey) ? readReceiptAgain : undefined}
        />
      </ProgressCard>
      {scans.typeChoices !== undefined && (
        <PalletTypeCard {...scans.typeChoices} choose={scans.choosePalletType} />
      )}
      {scans.closing && scans.inHand !== undefined && closeOffReason(scans) === undefined && (
        <CloseAskCard
          pallet={scans.inHand.code}
          count={scans.unitCount}
          close={scans.closePallet}
          keepOpen={scans.keepOpen}
        />
      )}
      {scans.closed !== undefined && (
        <PalletClosedCard pallet={scans.closed.palletCode} count={scans.closed.unitCount} />
      )}
      <ScanCards scans={scans} />
      <FlaggedPackagesCard issues={receipt.packageIssues} />
      <TurnedOffSlots />
      <FlagCards control={flag} readAgain={readReceiptAgain} />
      <ReceiveButtons
        flagOffKey={flag.offReasonKey}
        askToFlag={flag.ask}
        closeOffKey={closeOffReason(scans)}
        askToClose={scans.askToClose}
      />
    </>
  );
}

/** The unloading of one delivery, as MOB-Receive lays it out. */
function DeliveryView({
  frame,
  delivery,
  action,
  readRound,
  unansweredScans,
  unansweredFlags,
  actionSaved,
  onJudged,
  readReceiptAgain,
}: DeliveryProps) {
  const { receipt, freshness } = delivery;
  const placeText = usePlaceText(frame);
  const clock = useWorkedClock(receipt);
  const control = useUnloadingControl({
    state: receipt.unloading.state,
    freshness,
    action,
    connection: frame.connection,
  });
  const scans = useDeliveryScans({ delivery, readRound, unansweredScans, frame, onJudged });
  const flag = useDeliveryFlag({ delivery, frame, unanswered: unansweredFlags, scans, onJudged });
  if (scans.batch !== undefined) return <ReceiveBatch {...scans.batch} frame={frame} />;
  return (
    <FloorFrame
      titleKey="floor.receive.title"
      titleValues={{ number: receipt.deliveryNoteRef ?? receipt.number ?? NO_VALUE }}
      subtitleKey="floor.receive.subtitle"
      subtitleValues={{ vehicle: receipt.vehicleRef ?? NO_VALUE, clock }}
      placeText={placeText}
      connection={frame.connection}
      leading={{ kind: 'back', onPress: frame.back }}
      trailing={control.trailing}
      dock={
        <FieldScanDock
          onScan={flag.handleScan}
          lastCode={scans.lastCode}
          placeholderKey="floor.receive.hint"
          onCameraRefused={scans.onCameraRefused}
          cameraLent={flag.control.startedFlag.cameraOpen}
          focusLent={control.asking && control.typedReason.text !== undefined}
        />
      }
    >
      <ControlCards control={control} action={action} />
      <ScanAnswer scans={scans} />
      <OldReceiptCard
        freshness={freshness}
        actionSaved={actionSaved}
        readReceiptAgain={readReceiptAgain}
      />
      <ReceiveCards
        delivery={delivery}
        scans={scans}
        flag={flag.control}
        readReceiptAgain={readReceiptAgain}
      />
    </FloorFrame>
  );
}

interface UnloadingProps extends Frame {
  goodsReceiptId: string;
  unanswered: UnansweredSends;
  unansweredScans: UnansweredScans;
  unansweredFlags: UnansweredFlags;
}

function Unloading({
  goodsReceiptId,
  unanswered,
  unansweredScans,
  unansweredFlags,
  ...frame
}: UnloadingProps) {
  const [round, setRound] = useState(0);
  const [refreshes, setRefreshes] = useState(0);
  const [actionSaved, setActionSaved] = useState(false);
  const delivery = useDelivery(goodsReceiptId, round + refreshes);
  const readAll = () => setRound((before) => before + 1);
  const readReceiptAgain = () => setRefreshes((before) => before + 1);
  const onJudged = (judgement: Judgement) => {
    setActionSaved(judgement === 'applied');
    readReceiptAgain();
  };
  const action = useUnloadingAction(goodsReceiptId, unanswered, onJudged);
  useWhenConnectionReturns(frame.connection, () => {
    if (delivery.kind === 'failed' && failedForNetwork(delivery.error)) readAll();
    else if (delivery.kind === 'ready' && delivery.freshness.kind === 'old') {
      if (failedForNetwork(delivery.freshness.error)) readReceiptAgain();
    }
  });
  if (delivery.kind === 'ready') {
    return (
      <DeliveryView
        frame={frame}
        delivery={delivery}
        action={action}
        readRound={round + refreshes}
        unansweredScans={unansweredScans}
        unansweredFlags={unansweredFlags}
        actionSaved={actionSaved}
        onJudged={onJudged}
        readReceiptAgain={readReceiptAgain}
      />
    );
  }
  if (delivery.kind === 'loading') {
    return (
      <ReceiveFrame frame={frame}>
        <MessageText messageKey="floor.receive.detail.loading" />
      </ReceiveFrame>
    );
  }
  return (
    <ReceiveFrame frame={frame}>
      <FieldCard tone="error">
        <MessageText messageKey={readFailureKey(delivery.error, delivery.read)} />
        <FieldButton labelKey="floor.receive.tryAgain" onPress={readAll} />
      </FieldCard>
    </ReceiveFrame>
  );
}

/** MOB-Receive: the unloading of one goods receipt, its progress, and a scan that finds a declared package. */
export function ReceiveScreen({ route, back, connection, device }: ScreenProps) {
  const unanswered = useRef<UnansweredSends>(new Map());
  const unansweredScans = useRef<UnansweredScans>(new Map());
  const unansweredFlags = useRef<UnansweredFlags>(new Map());
  if (route.name !== 'receiving') return null;
  return (
    <Unloading
      key={route.goodsReceiptId}
      goodsReceiptId={route.goodsReceiptId}
      unanswered={unanswered.current}
      unansweredScans={unansweredScans.current}
      unansweredFlags={unansweredFlags.current}
      back={back}
      connection={connection}
      device={device}
    />
  );
}
