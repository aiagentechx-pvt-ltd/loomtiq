import type { Health, OutboundRecordKind } from '@loomtiq/contracts';
import type { ChipTone } from '@loomtiq/ui/form';
import { en, type MessageKey, type useMessages } from '@loomtiq/ui/shell';

export type FlowHealth = Health['rows'][number]['flows'][number]['health'];

/** The name of each outward flow, and what in loomtiq starts it. */
export const flowWords = {
  goods_receipt: {
    nameKey: 'integration.flow.goodsReceipt',
    triggerKey: 'integration.trigger.goodsReceipt',
  },
  production_issue: {
    nameKey: 'integration.flow.productionIssue',
    triggerKey: 'integration.trigger.productionIssue',
  },
  transfer: { nameKey: 'integration.flow.transfer', triggerKey: 'integration.trigger.transfer' },
  adjustment: {
    nameKey: 'integration.flow.adjustment',
    triggerKey: 'integration.trigger.adjustment',
  },
  status_change: {
    nameKey: 'integration.flow.statusChange',
    triggerKey: 'integration.trigger.statusChange',
  },
} as const satisfies Record<OutboundRecordKind, { nameKey: MessageKey; triggerKey: MessageKey }>;

export const healthLooks = {
  healthy: { tone: 'success', wordKey: 'integration.health.healthy' },
  errors: { tone: 'error', wordKey: 'integration.health.errors' },
  off: { tone: 'neutral', wordKey: 'integration.health.off' },
  paused: { tone: 'warning', wordKey: 'integration.health.paused' },
} as const satisfies Record<FlowHealth, { tone: ChipTone; wordKey: MessageKey }>;

function isMessageKey(key: string): key is MessageKey {
  return Object.hasOwn(en, key);
}

type Translate = ReturnType<typeof useMessages>;

/** The text of a key that came from an adapter, or `fallback` when the catalogue does not have it. */
export function catalogueText(key: string, t: Translate, fallback: string = key): string {
  return isMessageKey(key) ? t(key) : fallback;
}

/** An adapter's name: the text its module added to the catalogue, or its own key when there is none. */
export function adapterName(adapterKey: string, t: Translate): string {
  return catalogueText(`integration.adapter.${adapterKey}.label`, t, adapterKey);
}

/** A count with its thousands grouped: 1,204. */
export function countText(count: number): string {
  return count.toLocaleString('en-US');
}
