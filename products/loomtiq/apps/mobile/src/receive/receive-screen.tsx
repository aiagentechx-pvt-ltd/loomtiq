import { useRef, useState, type ReactNode } from 'react';
import {
  FieldButton,
  FieldCard,
  FloorFrame,
  MessageText,
  scanAccepted,
  scanRefused,
  useMobileUi,
} from '@loomtiq/mobile-ui';
import { useMinuteClock } from '../clock/use-minute-clock';
import { NoticeCard } from '../commands/notice-card';
import { useWhenConnectionReturns } from '../connection/use-when-connection-returns';
import type { ScreenProps } from '../navigation/routes';
import { FieldScanDock } from '../scan/scan-handling';
import { NotOnDeliveryCard, PackageFoundCard, ProgressCard, TurnedOffSlots } from './receive-cards';
import { PauseReasons, useUnloadingControl } from './receive-control';
import { failedForNetwork, readFailureKey, rereadFailureKey } from './receive-notices';
import { declaredPackageFor, progressByType } from './receive-packages';
import { useDelivery, type DeliveryLoad } from './receive-read';
import { useUnloadingAction, type UnansweredSends } from './use-unloading-action';
import { useWorkedClock } from './use-worked-clock';

type Ready = Extract<DeliveryLoad, { kind: 'ready' }>;
type Declared = Ready['packages']['rows'][number];
type Frame = Pick<ScreenProps, 'back' | 'connection' | 'device'>;
type Action = ReturnType<typeof useUnloadingAction>;

const NO_VALUE = '—';

/** The frame the screen has before the delivery is read, and when it cannot be. */
function ReceiveFrame({ frame, children }: { frame: Frame; children: ReactNode }) {
  const { t } = useMobileUi();
  const time = useMinuteClock();
  return (
    <FloorFrame
      titleKey="floor.home.receive"
      placeText={t('floor.frame.status', { time, unit: frame.device.deviceUnitCode })}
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
  /** Whether the last send was applied by the server: it decides what a failed re-read says. */
  actionSaved: boolean;
  readReceiptAgain: () => void;
}

/** The receipt on show could not be read again: it may be old, and a press reads it again. */
function OldReceiptCard({
  error,
  actionSaved,
  readReceiptAgain,
}: {
  error: unknown;
  actionSaved: boolean;
  readReceiptAgain: () => void;
}) {
  return (
    <FieldCard tone="error">
      <MessageText messageKey={rereadFailureKey(error, actionSaved)} />
      <FieldButton labelKey="floor.receive.tryAgain" onPress={readReceiptAgain} />
    </FieldCard>
  );
}

/** The last scan, and whether the camera was refused: a scan finds a declared package or is refused. */
function useScanned(declared: readonly Declared[]) {
  const [scan, setScan] = useState<{ code: string; found: Declared | undefined }>();
  const [cameraRefused, setCameraRefused] = useState(false);
  const handleScan = (code: string) => {
    const found = declaredPackageFor(declared, code);
    if (found === undefined) scanRefused();
    else scanAccepted();
    setCameraRefused(false);
    setScan({ code, found });
  };
  return { scan, cameraRefused, handleScan, onCameraRefused: () => setCameraRefused(true) };
}

/** What the last scan found: the declared package, "not on this delivery", or a refused camera. */
function ScanCards({ scan, cameraRefused }: ReturnType<typeof useScanned>) {
  return (
    <>
      {scan?.found !== undefined && <PackageFoundCard row={scan.found} />}
      {scan !== undefined && scan.found === undefined && <NotOnDeliveryCard code={scan.code} />}
      {cameraRefused && (
        <FieldCard tone="error">
          <MessageText messageKey="floor.dock.device.cameraRefused" />
        </FieldCard>
      )}
    </>
  );
}

/** The unloading of one delivery, as MOB-Receive lays it out. */
function DeliveryView({ frame, delivery, action, actionSaved, readReceiptAgain }: DeliveryProps) {
  const { receipt, packages, typeLabels, freshness } = delivery;
  const { t } = useMobileUi();
  const time = useMinuteClock();
  const clock = useWorkedClock(receipt);
  const control = useUnloadingControl({
    state: receipt.unloading.state,
    freshness,
    action,
    connection: frame.connection,
  });
  const scanned = useScanned(packages.rows);
  return (
    <FloorFrame
      titleKey="floor.receive.title"
      titleValues={{ number: receipt.deliveryNoteRef ?? receipt.number ?? NO_VALUE }}
      subtitleKey="floor.receive.subtitle"
      subtitleValues={{ vehicle: receipt.vehicleRef ?? NO_VALUE, clock }}
      placeText={t('floor.frame.status', { time, unit: frame.device.deviceUnitCode })}
      connection={frame.connection}
      leading={{ kind: 'back', onPress: frame.back }}
      trailing={control.trailing}
      dock={
        <FieldScanDock
          onScan={scanned.handleScan}
          lastCode={scanned.scan?.code}
          placeholderKey="floor.receive.hint"
          onCameraRefused={scanned.onCameraRefused}
        />
      }
    >
      {control.offReasonKey !== undefined && (
        <MessageText messageKey={control.offReasonKey} variant="support" />
      )}
      {control.asking && (
        <PauseReasons choose={control.choose} keepUnloading={control.keepUnloading} />
      )}
      {action.notice !== undefined && <NoticeCard notice={action.notice} />}
      {freshness.kind === 'old' && (
        <OldReceiptCard
          error={freshness.error}
          actionSaved={actionSaved}
          readReceiptAgain={readReceiptAgain}
        />
      )}
      <ProgressCard
        rows={progressByType(
          receipt.lines.flatMap((line) => line.units),
          packages.rows,
          typeLabels,
        )}
      />
      <ScanCards {...scanned} />
      <TurnedOffSlots />
    </FloorFrame>
  );
}

interface UnloadingProps extends Frame {
  goodsReceiptId: string;
  unanswered: UnansweredSends;
}

function Unloading({ goodsReceiptId, unanswered, ...frame }: UnloadingProps) {
  const [round, setRound] = useState(0);
  const [refreshes, setRefreshes] = useState(0);
  const [actionSaved, setActionSaved] = useState(false);
  const delivery = useDelivery(goodsReceiptId, round, round + refreshes);
  const readAll = () => setRound((before) => before + 1);
  const readReceiptAgain = () => setRefreshes((before) => before + 1);
  const action = useUnloadingAction(goodsReceiptId, unanswered, (judgement) => {
    setActionSaved(judgement === 'applied');
    readReceiptAgain();
  });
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
        actionSaved={actionSaved}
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
  if (route.name !== 'receiving') return null;
  return (
    <Unloading
      key={route.goodsReceiptId}
      goodsReceiptId={route.goodsReceiptId}
      unanswered={unanswered.current}
      back={back}
      connection={connection}
      device={device}
    />
  );
}
