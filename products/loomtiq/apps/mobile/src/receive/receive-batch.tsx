import { useState } from 'react';
import { StyleSheet } from 'react-native';
import { BarcodeCamera } from '@loomtiq/mobile-kit/device';
import {
  BatchScanner,
  DataText,
  FieldButton,
  FieldCard,
  FloorFrame,
  MessageText,
  SplitRow,
  StatusTag,
  scanAccepted,
  scanRefused,
  useBatchScan,
  type StatusTagTone,
} from '@loomtiq/mobile-ui';
import type { MessageKey } from '@loomtiq/i18n';
import { NoticeCard } from '../commands/notice-card';
import type { ScreenProps } from '../navigation/routes';
import { useBackPress } from '../navigation/use-back-press';
import { useSessionActivity } from '../sign-in/session-activity';
import { judgeForBatch, type BatchRules } from './receive-batch-judge';
import { usePlaceText } from './use-place-text';
import {
  useBatchSends,
  type BatchSend,
  type BatchSendsInput,
  type BatchSendState,
} from './use-batch-sends';

export interface ReceiveBatchProps extends BatchRules, BatchSendsInput {
  frame: Pick<ScreenProps, 'connection' | 'device'>;
  /** Back to the unloading of the delivery. */
  close: () => void;
}

const STATE_TAGS = {
  waiting: { tone: 'neutral', labelKey: 'floor.receive.batch.state.waiting' },
  sending: { tone: 'blue', labelKey: 'floor.receive.batch.state.sending' },
  recorded: { tone: 'teal', labelKey: 'floor.receive.batch.state.recorded' },
  recordedBefore: { tone: 'amber', labelKey: 'floor.receive.batch.recordedBefore' },
  failed: { tone: 'rose', labelKey: 'floor.receive.batch.state.failed' },
} as const satisfies Record<BatchSendState['kind'], { tone: StatusTagTone; labelKey: MessageKey }>;

/** One package of the batch, how far it is, and why it failed. */
function SendRow({ send: { declared, state } }: { send: BatchSend }) {
  return (
    <>
      <SplitRow
        left={<DataText text={declared.packageCode} />}
        right={<StatusTag {...STATE_TAGS[state.kind]} />}
      />
      {state.kind === 'failed' && <NoticeCard notice={state.notice} />}
    </>
  );
}

/** What became of each package, and the way to send those that were not recorded again. */
function BatchReview({
  batchSends: { sends, sending, unsentCount, palletClosed, sendAgain },
  close,
}: {
  batchSends: ReturnType<typeof useBatchSends>;
  close: () => void;
}) {
  const recorded = sends.length - unsentCount;
  // Nothing goes on a closed pallet: another one is taken up on the delivery.
  const canSend = unsentCount > 0 && !palletClosed;
  return (
    <>
      <FieldCard labelKey="floor.batch.title">
        <MessageText
          messageKey="floor.receive.batch.progress"
          values={{ recorded, count: sends.length }}
        />
        {sends.map((send) => (
          <SendRow key={send.declared.packageId} send={send} />
        ))}
      </FieldCard>
      {!sending && canSend && (
        <FieldButton
          labelKey="floor.receive.batch.sendAgain"
          labelValues={{ count: unsentCount }}
          tone="primary"
          onPress={sendAgain}
        />
      )}
      {!sending && !canSend && (
        <FieldButton labelKey="floor.receive.batch.close" tone="primary" onPress={close} />
      )}
    </>
  );
}

function LeaveAskCard({
  count,
  leave,
  stay,
}: {
  count: number;
  leave: () => void;
  stay: () => void;
}) {
  return (
    <FieldCard tone="warning">
      <MessageText messageKey="floor.receive.batch.leaveAsk" values={{ count }} />
      <FieldButton labelKey="floor.receive.batch.stay" tone="primary" onPress={stay} />
      <FieldButton labelKey="floor.receive.batch.leave" onPress={leave} />
    </FieldCard>
  );
}

/** The camera that reads package after package, until Done hands them over to be recorded. */
function BatchCamera({
  batch,
  start,
}: {
  batch: ReturnType<typeof useBatchScan>;
  start: (names: readonly string[]) => void;
}) {
  const noteActivity = useSessionActivity();
  const [cameraRefused, setCameraRefused] = useState(false);
  const readCode = (code: string) => {
    if (!noteActivity()) return;
    if (batch.read(code).kind === 'new') scanAccepted();
    else scanRefused();
  };
  return (
    <>
      {cameraRefused && (
        <FieldCard tone="error">
          <MessageText messageKey="floor.dock.device.cameraRefused" />
        </FieldCard>
      )}
      <BatchScanner batch={batch} onDone={start}>
        <BarcodeCamera
          onCode={readCode}
          onRefused={() => setCameraRefused(true)}
          style={StyleSheet.absoluteFill}
        />
      </BatchScanner>
    </>
  );
}

function packageNamed(packages: BatchRules['packages'], packageCode: string) {
  const declared = packages.find((row) => row.packageCode === packageCode);
  if (declared === undefined) throw new Error(`Package ${packageCode} is not on the delivery.`);
  return declared;
}

/** `MOB-Camera` in receiving: scans package after package onto the pallet in hand, then records each and says what became of it. */
export function ReceiveBatch(props: ReceiveBatchProps) {
  const { frame, close, packages, pallet } = props;
  const placeText = usePlaceText(frame.device);
  const batch = useBatchScan((code) => judgeForBatch(props, code));
  const batchSends = useBatchSends(props);
  const [asking, setAsking] = useState(false);
  const isReviewing = batchSends.sends.length > 0;
  const unsentCount = isReviewing ? batchSends.unsentCount : batch.taken.length;
  const start = (names: readonly string[]) => {
    setAsking(false);
    batchSends.start(names.map((name) => packageNamed(packages, name)));
  };
  /** Back waits for the answer to a send, and asks before codes are lost. */
  const leave = () => {
    if (batchSends.sending) return;
    if (unsentCount > 0) setAsking(true);
    else close();
  };
  useBackPress(leave);
  return (
    <FloorFrame
      titleKey="floor.receive.batch.title"
      subtitleKey="floor.receive.batch.subtitle"
      subtitleValues={{ pallet: pallet.code }}
      placeText={placeText}
      connection={frame.connection}
      leading={{ kind: 'back', onPress: leave }}
    >
      {asking && !batchSends.sending && unsentCount > 0 && (
        <LeaveAskCard count={unsentCount} leave={close} stay={() => setAsking(false)} />
      )}
      {isReviewing ? (
        <BatchReview batchSends={batchSends} close={leave} />
      ) : (
        <BatchCamera batch={batch} start={start} />
      )}
    </FloorFrame>
  );
}
