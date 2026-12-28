import {
  inventoryReadLimits,
  inventoryReadPaths,
  stockPageSchema,
  type StockLine,
  type StockPage,
} from '@loomtiq/contracts';
import type { MessageKey } from '@loomtiq/i18n';
import { DataText, EyebrowHeading, FieldCard, MessageText, SplitRow } from '@loomtiq/mobile-ui';
import type { AppRoute } from '../navigation/routes';
import { noticeForFailure, ScanNoticeCard, type ScanNotice } from '../scan/scan-handling';
import { quantityText } from './quantity-text';
import { StockStatusTag } from './stock-status-tag';
import { lineStatus } from './unit-lines';
import { useRead, type ReadResult } from './use-read';

/** The stock read asks about one place or one variant. */
export type StockFilter = { locationId: string } | { variantId: string };

type StockRead = ReadResult<StockPage>;

function stockPath(filter: StockFilter): string {
  const asked =
    'locationId' in filter ? `locationId=${filter.locationId}` : `variantId=${filter.variantId}`;
  return `${inventoryReadPaths.stock}?${asked}&pageSize=${inventoryReadLimits.pageSizeDefault}`;
}

/** The first page of stock for the filter, read for one scan round. */
export function useStock(filter: StockFilter, round: number): StockRead {
  return useRead(stockPath(filter), round, stockPageSchema);
}

/** A failed stock read has its own words, except when the network or the person's rights are the cause. */
function noticeForStockFailure(error: unknown): ScanNotice {
  const notice = noticeForFailure(error);
  return notice.kind === 'failed' ? { kind: 'stockFailed' } : notice;
}

/** The stock lines of a place or a variant, each with its status, quantity and unit. */
export function StockLinesCard({
  stock,
  describe,
  emptyKey,
  onPick,
}: {
  stock: StockRead;
  /** What a line says about itself: the parts of it the card above does not already say. */
  describe: (line: StockLine) => string[];
  /** What an empty read says; it differs for a place, which holds stock directly and in places inside it. */
  emptyKey: MessageKey;
  onPick: (route: AppRoute) => void;
}) {
  if (stock.kind === 'loading') return <MessageText messageKey="floor.lookup.stockLoading" />;
  if (stock.kind === 'failed') {
    return <ScanNoticeCard notice={noticeForStockFailure(stock.error)} onPick={onPick} />;
  }
  const { rows, nextPageToken } = stock.value;
  return (
    <FieldCard>
      <EyebrowHeading messageKey="floor.lookup.stock" />
      {nextPageToken !== null && (
        <MessageText
          messageKey="floor.lookup.stockMore"
          values={{ count: rows.length }}
          variant="support"
        />
      )}
      {rows.length === 0 && <MessageText messageKey={emptyKey} />}
      {rows.map((line) => (
        <SplitRow
          key={line.stockKeyId}
          left={<DataText text={[...describe(line), quantityText(line.onHand)].join(' · ')} />}
          right={<StockStatusTag status={lineStatus(line)} />}
        />
      ))}
    </FieldCard>
  );
}
