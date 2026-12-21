import type { StockLine } from '@loomtiq/contracts';
import { StatusTag, type StatusTagTone } from '@loomtiq/mobile-ui';

const STATUS_TONES: Record<StockLine['status'], StatusTagTone> = {
  available: 'teal',
  quality_hold: 'amber',
  blocked: 'rose',
  damaged: 'rose',
};

/** The status of stock in the words and tone every lookup card uses. */
export function StockStatusTag({ status }: { status: StockLine['status'] }) {
  return <StatusTag tone={STATUS_TONES[status]} labelKey={`floor.lookup.status.${status}`} />;
}
