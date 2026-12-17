import type { LayoutPatch, MessageKey, ProductOption, ScopeSwitcherProps } from '@loomtiq/ui/shell';
import type { MenuResponse } from '../session/menu';

export const supplierHomePath = '/purchasing/supplier';

const inkColours: LayoutPatch = { topColour: 'ink', railColour: 'ink' };

export interface PartyFrame {
  /** Replaces the organisation in the header with the supplier. */
  scope: Pick<ScopeSwitcherProps, 'organisation' | 'company'>;
  productLabelKey: MessageKey;
  /** The nearest existing chrome colour (ADR-0031 Q13). */
  colours: LayoutPatch;
  /** Where `/` starts. */
  home: string;
}

/** How the shell looks for a supplier user; null for staff, whose frame is unchanged. */
export function partyFrame(menu: MenuResponse): PartyFrame | null {
  const party = menu.user.party;
  if (!party) {
    return null;
  }
  return {
    scope: { organisation: undefined, company: `${party.name} (${party.code})` },
    productLabelKey: 'purchasing.supplierPortal.crumb',
    colours: inkColours,
    home: supplierHomePath,
  };
}

/** The product switcher's one entry: "Supplier portal" for a supplier user, else loomtiq. */
export function shellProducts(frame: PartyFrame | null): ProductOption[] {
  const labelKey = frame?.productLabelKey ?? 'shell.product.loomtiq';
  return [{ id: 'loomtiq', labelKey, current: true }];
}
