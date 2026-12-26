import { StatusTag, type StatusTagTone } from '@loomtiq/mobile-ui';
import type { LookupStatus } from './unit-lines';

const STATUS_TONES: Record<LookupStatus, StatusTagTone> = {
  available: 'teal',
  quality_hold: 'amber',
  on_hold: 'amber',
  blocked: 'rose',
  damaged: 'rose',
};

/** The status of stock in the words and tone every lookup card uses. */
export function StockStatusTag({ status }: { status: LookupStatus }) {
  return <StatusTag tone={STATUS_TONES[status]} labelKey={`floor.lookup.status.${status}`} />;
}
