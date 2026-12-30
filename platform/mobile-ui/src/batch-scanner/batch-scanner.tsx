import type { ReactNode } from 'react';
import { View } from 'react-native';
import type { MessageKey, MessageValues } from '@loomtiq/i18n';
import type { ToneName } from '@loomtiq/tokens';
import { DataText } from '../data-text/data-text';
import { FieldButton } from '../field-button/field-button';
import { FieldCard } from '../field-card/field-card';
import { KitText } from '../kit-text/kit-text';
import { MessageText } from '../message-text/message-text';
import { useMobileUi } from '../provider/mobile-ui-provider';
import { SplitRow } from '../split-row/split-row';
import { StatusTag } from '../status-tag/status-tag';
import { Viewfinder } from '../viewfinder/viewfinder';
import type { BatchRead, BatchScan } from './use-batch-scan';

const VIEW_HEIGHT = 330;
const PART_GAP = 12;
const READS_SHOWN = 3;
const READ_GAP = 6;
const READS_INSET = 12;
const TAG_PADDING_BLOCK = 3;
const TAG_PADDING_INLINE = 8;
const TAG_RADIUS = 6;
const TAG_SIZE = 12;

export interface BatchScannerProps {
  batch: Pick<BatchScan, 'reads' | 'taken'>;
  /** Hands over the names taken, in the order they were read. */
  onDone: (taken: readonly string[]) => void;
  /** The camera, which fills the view behind the frame; it gives each code to `batch.read`. */
  children?: ReactNode;
}

const READ_LOOK = {
  new: { tone: 'teal', messageKey: 'floor.batch.read.new' },
  repeated: { tone: 'amber', messageKey: 'floor.batch.read.repeated' },
  refused: { tone: 'rose', messageKey: 'floor.batch.read.refused' },
} as const satisfies Record<BatchRead['kind'], { tone: ToneName; messageKey: MessageKey }>;

/** The result of one read in words, so that nobody needs to see its colour or hear a sound. A long reason wraps. */
function ReadTag({ read }: { read: BatchRead }) {
  const { colours, t } = useMobileUi();
  const { tone, messageKey } = READ_LOOK[read.kind];
  const values: MessageValues =
    read.kind === 'refused'
      ? { code: read.code, reason: t(read.reasonKey, read.reasonValues) }
      : { code: read.name };
  return (
    <View
      style={{
        alignSelf: 'flex-start',
        paddingVertical: TAG_PADDING_BLOCK,
        paddingHorizontal: TAG_PADDING_INLINE,
        borderRadius: TAG_RADIUS,
        backgroundColor: colours.tones[tone].soft,
      }}
    >
      <KitText style={{ fontSize: TAG_SIZE, fontWeight: '900', color: colours.tones[tone].strong }}>
        {t(messageKey, values)}
      </KitText>
    </View>
  );
}

/** The newest reads over the foot of the view, the last one lowest; a screen reader hears each. */
function NewestReads({ reads }: { reads: readonly BatchRead[] }) {
  const firstShown = Math.max(0, reads.length - READS_SHOWN);
  return (
    <View
      testID="batch-newest-reads"
      accessibilityLiveRegion="polite"
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: READS_INSET,
        right: READS_INSET,
        bottom: READS_INSET,
        gap: READ_GAP,
      }}
    >
      {reads.slice(firstShown).map((read, index) => (
        <ReadTag key={firstShown + index} read={read} />
      ))}
    </View>
  );
}

function CountRow({ labelKey, count }: { labelKey: MessageKey; count: number }) {
  return (
    <SplitRow
      left={<MessageText messageKey={labelKey} />}
      right={<DataText text={String(count)} />}
    />
  );
}

/** The count of each result. A code held before the camera is read again and again, so each counts once. */
function BatchCounts({ batch: { reads, taken } }: Pick<BatchScannerProps, 'batch'>) {
  const repeated = new Set(reads.flatMap((read) => (read.kind === 'repeated' ? [read.name] : [])));
  const refused = new Set(reads.flatMap((read) => (read.kind === 'refused' ? [read.code] : [])));
  const count = taken.length + repeated.size + refused.size;
  return (
    <FieldCard labelKey="floor.batch.title">
      <StatusTag tone="blue" labelKey="floor.batch.codes" values={{ count }} />
      <CountRow labelKey="floor.batch.new" count={taken.length} />
      <CountRow labelKey="floor.batch.repeated" count={repeated.size} />
      <CountRow labelKey="floor.batch.refused" count={refused.size} />
    </FieldCard>
  );
}

/** `MOB-Camera`: reads code after code, says what became of each, and hands the taken ones over at the end. */
export function BatchScanner({ batch, onDone, children }: BatchScannerProps) {
  const { taken, reads } = batch;
  return (
    <View style={{ gap: PART_GAP }}>
      <View>
        <Viewfinder height={VIEW_HEIGHT}>{children}</Viewfinder>
        <NewestReads reads={reads} />
      </View>
      <BatchCounts batch={batch} />
      <FieldButton
        labelKey="floor.batch.done"
        labelValues={{ count: taken.length }}
        tone="primary"
        offReasonKey={taken.length === 0 ? 'floor.batch.nothingTaken' : undefined}
        onPress={() => onDone(taken)}
      />
    </View>
  );
}
