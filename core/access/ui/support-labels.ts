import type { ChipTone } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import type { TicketCategory, TicketPriority, TicketStatus } from './support-api';

/** How the support screens name a ticket's category, priority and status. */
export const CATEGORY_KEY: Record<TicketCategory, MessageKey> = {
  'application-issue': 'support.category.application-issue',
  'transaction-error': 'support.category.transaction-error',
  access: 'support.category.access',
  'how-to': 'support.category.how-to',
  other: 'support.category.other',
};

export const PRIORITY: Record<TicketPriority, { key: MessageKey; tone: ChipTone }> = {
  low: { key: 'support.priority.low', tone: 'neutral' },
  medium: { key: 'support.priority.medium', tone: 'info' },
  high: { key: 'support.priority.high', tone: 'warning' },
  critical: { key: 'support.priority.critical', tone: 'error' },
};

export const STATUS: Record<TicketStatus, { key: MessageKey; tone: ChipTone }> = {
  open: { key: 'support.status.open', tone: 'info' },
  'in-progress': { key: 'support.status.in-progress', tone: 'warning' },
  resolved: { key: 'support.status.resolved', tone: 'success' },
  closed: { key: 'support.status.closed', tone: 'neutral' },
};

/** A history entry's status, which the contract types as any string. */
export function statusKey(status: string): MessageKey {
  return Object.hasOwn(STATUS, status)
    ? STATUS[status as TicketStatus].key
    : 'support.status.other';
}

export function useSizeLabel() {
  const t = useMessages();
  return (bytes: number) =>
    bytes < 1024 * 1024
      ? t('support.size.kb', { size: Math.max(1, Math.round(bytes / 1024)) })
      : t('support.size.mb', { size: (bytes / (1024 * 1024)).toFixed(1) });
}
