import { Button, FactList, formatPlainDate, SectionCard, StatusChip } from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import type { DispatchRow } from './dispatch-filter';
import { DispatchSheetFacts } from './dispatch-sheet-facts';
import { statusLooks } from './dispatch-table';
import type { DispatchSheetApi } from './use-settled-sheet';

export interface DispatchDetailCardProps {
  api: DispatchSheetApi;
  row: DispatchRow;
  onOpen: (dispatchId: string) => void;
  /** Given only for a user who may cancel; a ready dispatch then shows the action. */
  onCancel?: (row: DispatchRow) => void;
}

function RowFacts({ row }: { row: DispatchRow }) {
  const t = useMessages();
  const clock = useBranchClock();
  return (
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
  );
}

/** The selected dispatch beside the register: the facts of its row, then those of its sheet. */
export function DispatchDetailCard({ api, row, onOpen, onCancel }: DispatchDetailCardProps) {
  const t = useMessages();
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
      <RowFacts row={row} />
      <DispatchSheetFacts
        // A new version, such as after a cancel, reads the sheet again.
        key={`${row.dispatchId}/${row.version}`}
        api={api}
        dispatchId={row.dispatchId}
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
