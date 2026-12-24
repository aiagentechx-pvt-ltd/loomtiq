import { useState } from 'react';
import {
  actionableDeliveryStatuses,
  type DeliveryDetail,
  type DeliveryRow,
  type DeliveryStatus,
} from '@loomtiq/contracts';
import {
  Button,
  ErrorState,
  FactList,
  FormDialog,
  InlineAlert,
  LoadingState,
  SectionCard,
  StatusChip,
  TextField,
  type ChipTone,
} from '@loomtiq/ui/form';
import { useBranchClock, useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { AttemptsTable } from './attempts-table';
import { documentName } from './delivery-actions';
import { countText } from './integration-words';
import type { OpenedDetail } from './use-delivery-detail';

const RECORD_INDENT = 2;
const actionable: readonly DeliveryStatus[] = actionableDeliveryStatuses;

const statusLooks = {
  queued: { tone: 'info', wordKey: 'integration.delivery.status.queued' },
  sending: { tone: 'info', wordKey: 'integration.delivery.status.sending' },
  waiting: { tone: 'warning', wordKey: 'integration.delivery.status.waiting' },
  held: { tone: 'warning', wordKey: 'integration.delivery.status.held' },
  error: { tone: 'error', wordKey: 'integration.delivery.status.error' },
  delivered: { tone: 'success', wordKey: 'integration.delivery.status.delivered' },
  ignored: { tone: 'neutral', wordKey: 'integration.delivery.status.ignored' },
  marked_posted: { tone: 'success', wordKey: 'integration.delivery.status.markedPosted' },
  skipped: { tone: 'neutral', wordKey: 'integration.delivery.status.skipped' },
} as const satisfies Record<DeliveryStatus, { tone: ChipTone; wordKey: MessageKey }>;

function numberThere({ externalReference }: DeliveryDetail): string | null {
  return externalReference === null ? null : externalReference.documentNumber;
}

/** With a number from the external system a document is posted there. Without one it only arrived. */
function DeliveryStatusChip({ detail }: { detail: DeliveryDetail }) {
  const t = useMessages();
  const look = statusLooks[detail.status];
  const isPosted = detail.status === 'delivered' && numberThere(detail) !== null;
  return (
    <StatusChip tone={look.tone}>
      {t(isPosted ? 'integration.delivery.status.posted' : look.wordKey)}
    </StatusChip>
  );
}

/** Null when the record could not be built: then nothing says how many lines there are. */
function linesText({ record }: DeliveryDetail): string | null {
  return record === null ? null : countText(record.lines.length);
}

function DeliveryFacts({ detail }: { detail: DeliveryDetail }) {
  const t = useMessages();
  const { formatDateTime } = useBranchClock();
  const facts: [MessageKey, string | null][] = [
    ['integration.flows.column.connection', detail.connection.name],
    ['integration.delivery.lines', linesText(detail)],
    ['integration.delivery.lastTry', detail.lastAttemptAt && formatDateTime(detail.lastAttemptAt)],
    ['integration.delivery.nextTry', detail.nextAttemptAt && formatDateTime(detail.nextAttemptAt)],
    ['integration.runs.markPosted.number', numberThere(detail)],
    ['integration.delivery.closedBy', detail.closedBy && detail.closedBy.name],
    ['integration.runs.ignore.reason', detail.closeReason],
  ];
  return (
    <FactList
      entries={facts
        .filter(([, value]) => value !== null)
        .map(([labelKey, value]) => ({ key: labelKey, label: t(labelKey), value }))}
    />
  );
}

interface DetailActions {
  /** Null when the user may not act. */
  onMarkPosted: (() => void) | null;
  isLocked: boolean;
}

function DetailBody({
  detail,
  onMarkPosted,
  isLocked,
}: DetailActions & { detail: DeliveryDetail }) {
  const t = useMessages();
  const [isRecordOpen, setIsRecordOpen] = useState(false);
  const hasRecord = detail.record !== null;
  const canMarkPosted = onMarkPosted !== null && actionable.includes(detail.status);
  return (
    <>
      <DeliveryFacts detail={detail} />
      {hasRecord ? null : (
        <InlineAlert
          tone="warning"
          title={t('integration.delivery.noRecord', { message: detail.message ?? '' })}
        />
      )}
      <AttemptsTable attempts={detail.attempts} />
      <div className="lq-page-actions">
        {hasRecord ? (
          <Button onClick={() => setIsRecordOpen(true)}>
            {t('integration.delivery.viewRecord')}
          </Button>
        ) : null}
        {canMarkPosted ? (
          <Button disabled={isLocked} onClick={onMarkPosted}>
            {t('integration.runs.markPosted')}
          </Button>
        ) : null}
      </div>
      <FormDialog
        open={isRecordOpen}
        title={t('integration.delivery.viewRecord')}
        onCancel={() => setIsRecordOpen(false)}
      >
        <TextField
          labelKey="integration.delivery.record"
          name="record"
          multiline
          readOnly
          value={JSON.stringify(detail.record, null, RECORD_INDENT)}
        />
      </FormDialog>
    </>
  );
}

export interface DeliveryDetailCardProps extends DetailActions {
  delivery: DeliveryRow;
  opened: OpenedDetail;
}

/** One document of the queue: where it stands, every try, and the record that is sent. */
export function DeliveryDetailCard({ delivery, opened, ...actions }: DeliveryDetailCardProps) {
  const t = useMessages();
  const { kind, detail, reload } = opened;
  return (
    <SectionCard
      title={t('integration.delivery.title', { document: documentName(delivery, t) })}
      headerEnd={detail === null ? undefined : <DeliveryStatusChip detail={detail} />}
    >
      {kind === 'loading' ? <LoadingState /> : null}
      {kind === 'failed' ? (
        <ErrorState titleKey="integration.delivery.loadFailed" onRetry={reload} />
      ) : null}
      {detail === null ? null : <DetailBody detail={detail} {...actions} />}
    </SectionCard>
  );
}
