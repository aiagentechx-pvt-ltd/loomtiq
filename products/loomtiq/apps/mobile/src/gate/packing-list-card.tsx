import { useMobileUi, DataText, FieldCard, HistoryRow, MessageText } from '@loomtiq/mobile-ui';
import type { ReadResult } from '../lookup/use-read';
import { quantityText } from '../lookup/quantity-text';
import { gateFailureKey } from './gate-failure';
import type { PassSheet } from './use-pass-details';

const SHEET_FAILURE = {
  forbidden: 'floor.gate.check.sheetForbidden',
  failed: 'floor.gate.check.sheetFailed',
} as const;

interface PackedLine {
  key: string;
  item: string;
  quantity: string;
  /** The lot and the packages, or the unit it ships in. */
  details: string;
}

function usePackedLines(packed: PassSheet): PackedLine[] {
  const { t } = useMobileUi();
  const joined = (parts: readonly (string | null | undefined)[]) =>
    parts.filter((part) => typeof part === 'string').join(' · ');
  if (packed.direction === 'inbound') {
    return packed.sheet.lines.map((line) => ({
      key: `${line.purchaseOrder.id}-${line.lineNumber}-${line.lotCode ?? ''}`,
      item: line.item.name,
      quantity: quantityText(line.quantity),
      details: joined([
        line.lotCode,
        t('floor.gate.check.packageCount', { count: line.packageCount }),
      ]),
    }));
  }
  return packed.sheet.lines.map((line) => ({
    key: String(line.lineNumber),
    item: line.item.name,
    quantity: quantityText(line.quantity),
    details: joined([line.lotCode, line.handlingUnit?.code]),
  }));
}

function PackedLines({ packed }: { packed: PassSheet }) {
  const lines = usePackedLines(packed);
  return (
    <FieldCard labelKey="floor.gate.check.packingList">
      {lines.map(({ key, item, quantity, details }) => (
        <FieldCard key={key}>
          <HistoryRow text={item} dateText={quantity} />
          {details === '' ? null : <DataText text={details} size="small" />}
        </FieldCard>
      ))}
    </FieldCard>
  );
}

/** What the papers say the vehicle carries, line by line. */
export function PackingListCard({ sheet }: { sheet: ReadResult<PassSheet> }) {
  if (sheet.kind === 'loading') return <MessageText messageKey="floor.gate.check.sheetLoading" />;
  if (sheet.kind === 'failed') {
    return (
      <FieldCard tone="error">
        <MessageText messageKey={gateFailureKey(sheet.error, SHEET_FAILURE)} />
      </FieldCard>
    );
  }
  return <PackedLines packed={sheet.value} />;
}
