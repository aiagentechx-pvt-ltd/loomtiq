import type { MessageKey } from '@loomtiq/ui/shell';
import type { DispatchStatus } from './shipping-api';

export type DispatchTabKey = 'ready' | 'shipped' | 'all';

interface DispatchTab {
  key: DispatchTabKey;
  labelKey: MessageKey;
  emptyKey: MessageKey;
  /** The status the board asks for; none asks for every dispatch. */
  status: DispatchStatus | undefined;
}

/** The register's tabs, in the order the strip shows them. */
export const dispatchTabs: readonly DispatchTab[] = [
  {
    key: 'ready',
    labelKey: 'shipping.tab.ready',
    emptyKey: 'shipping.empty.ready',
    status: 'ready',
  },
  {
    key: 'shipped',
    labelKey: 'shipping.tab.shipped',
    emptyKey: 'shipping.empty.shipped',
    status: 'shipped',
  },
  { key: 'all', labelKey: 'shipping.tab.all', emptyKey: 'shipping.empty.all', status: undefined },
];

export function isDispatchTabKey(value: string): value is DispatchTabKey {
  return dispatchTabs.some((tab) => tab.key === value);
}

export function dispatchTabOf(key: DispatchTabKey): DispatchTab {
  const tab = dispatchTabs.find((entry) => entry.key === key);
  if (!tab) {
    throw new Error(`Unknown dispatch tab: ${key}`);
  }
  return tab;
}
