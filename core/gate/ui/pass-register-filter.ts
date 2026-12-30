import { gatePassDirections, type GatePassDirection } from '@loomtiq/contracts';
import type { MessageKey } from '@loomtiq/ui/shell';

/** The register's tabs, in the order the strip shows them. */
export const passTabs = [...gatePassDirections, 'all'] as const;

export type PassTabKey = (typeof passTabs)[number];

/** What the person chose: the tab, and the text in the search field. */
export interface PassRegisterFilter {
  tab: PassTabKey;
  search: string;
}

export const passTabLabelKeys = {
  inbound: 'gate.register.tab.inbound',
  outbound: 'gate.register.tab.outbound',
  all: 'gate.register.tab.all',
} as const satisfies Record<PassTabKey, MessageKey>;

/** Whether a value from outside, such as the page address, names a tab of the register. */
export function isPassTabKey(value: string | null): value is PassTabKey {
  return passTabs.some((tab) => tab === value);
}

/** The direction a tab asks the server for; none asks for both. */
export function directionOfTab(tab: PassTabKey): GatePassDirection | undefined {
  return tab === 'all' ? undefined : tab;
}
