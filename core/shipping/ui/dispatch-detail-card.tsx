import { Button, FactList, formatPlainDate, SectionCard, StatusChip } from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import type { DispatchRow } from './dispatch-filter';
import { statusLooks } from './dispatch-table';

export interface DispatchDetailCardProps {
  row: DispatchRow;
  onOpen: (dispatchId: string) => void;
  /** Given only for a user who may cancel; a ready dispatch then shows the action. */
  onCancel?: (row: DispatchRow) => void;
}

/** The selected dispatch beside the register: the facts of its row and a way to open it. */
export function DispatchDetailCard({ row, onOpen, onCancel }: DispatchDetailCardProps) {
  const t = useMessages();
  const clock = useBranchClock();
  const look = statusLooks[row.status];
  return (
    <SectionCard
      title={t('shipping.detail.title', { number: row.number, customer: row.customerName })}
      headerEnd={
        <StatusChip tone={look.tone} dot>
          {t(look.wordKey)}
        </StatusChip>
      }
    >
      <FactList
        entries={[
          {
            key: 'date',
            label: t('shipping.column.date'),
            value: formatPlainDate(row.businessDate),
          },
          {
            key: 'reference',
            label: t('shipping.column.customerReference'),
            value: row.customerReference,
          },
          { key: 'vehicle', label: t('shipping.column.vehicle'), value: row.vehicleRef },
          { key: 'units', label: t('shipping.column.units'), value: String(row.unitCount) },
          { key: 'lines', label: t('shipping.detail.lines'), value: String(row.lineCount) },
          row.shippedAt === null
            ? null
            : {
                key: 'shippedAt',
                label: t('shipping.detail.shippedAt'),
                value: clock.formatDateTime(row.shippedAt),
              },
        ]}
      />
      <Button
        onClick={() => {
          onOpen(row.dispatchId);
        }}
      >
        {t('shipping.detail.open')}
      </Button>
      {onCancel !== undefined && row.status === 'ready' ? (
        <Button
          onClick={() => {
            onCancel(row);
          }}
        >
          {t('shipping.cancel.action')}
        </Button>
      ) : null}
    </SectionCard>
  );
}
