import type { ItemDefinitions } from '@loomtiq/contracts';
import { translate } from '@loomtiq/ui/shell';
import { attributeField, itemAttributes } from './item-draft';

interface ItemFieldLabel {
  /** The field's name, as the server writes it in a refusal. */
  readonly name: string;
  readonly label: string;
}

/** The fields that a saved item can change, in the form's order. */
export function changeableFields(definitions: ItemDefinitions): ItemFieldLabel[] {
  return [
    { name: 'name', label: translate('item.field.name') },
    { name: 'itemClass', label: translate('item.field.class') },
    { name: 'active', label: translate('item.field.active') },
    ...itemAttributes(definitions).map(({ code, label }) => ({
      name: attributeField(code),
      label,
    })),
  ];
}

/** Every field of the form. */
export function itemFields(definitions: ItemDefinitions): ItemFieldLabel[] {
  return [
    { name: 'code', label: translate('item.field.code') },
    { name: 'baseUnitId', label: translate('item.field.baseUnit') },
    { name: 'baseDecimals', label: translate('item.field.baseDecimals') },
    { name: 'roundMode', label: translate('item.field.roundMode') },
    ...changeableFields(definitions),
  ];
}
