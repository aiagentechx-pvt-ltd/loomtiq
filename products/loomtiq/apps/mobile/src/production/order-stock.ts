import type { ProductionOrderLine, StockLine } from '@loomtiq/contracts';
import { quantityText } from '../lookup/quantity-text';
import { textParts } from '../lookup/unit-lines';

type ItemAndVariant = Pick<ProductionOrderLine, 'item' | 'variant'>;

export const isSameItem = (one: ItemAndVariant, other: ItemAndVariant): boolean =>
  one.item.id === other.item.id && (one.variant?.id ?? null) === (other.variant?.id ?? null);

/** Which lot, in which unit, at which place: what tells two stock lines of an item apart. */
export const stockText = ({ lot, handlingUnit, location, onHand }: StockLine): string =>
  textParts(lot?.code, handlingUnit?.code, location.code, quantityText(onHand)).join(' · ');
