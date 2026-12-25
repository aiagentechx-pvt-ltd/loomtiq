import type { ItemDefinitions, ItemDetail } from '@loomtiq/contracts';
import { textOrDash } from '@loomtiq/ui/form';
import { translate } from '@loomtiq/ui/shell';
import { attributesOf, attributeTexts, yesOrNo } from './attribute-draft';
import { attributeFormFields, coreField, type FormField, type RecordDraft } from './form-field';
import type { ItemUnit } from './item-list';

/** What the item form holds. */
export interface ItemDraft extends RecordDraft {
  readonly code: string;
  readonly name: string;
  readonly baseUnitId: string;
  readonly baseDecimals: number | null;
  readonly roundMode: ItemDetail['roundMode'];
  readonly itemClass: string | null;
}

export function newItemDraft(definitions: ItemDefinitions): ItemDraft {
  return {
    code: '',
    name: '',
    baseUnitId: '',
    baseDecimals: 0,
    roundMode: 'half-up',
    itemClass: null,
    active: true,
    attributes: attributeTexts(attributesOf(definitions, 'item'), []),
  };
}

export function draftOfItem(item: ItemDetail, definitions: ItemDefinitions): ItemDraft {
  const { code, name, baseUnitId, baseDecimals, roundMode, itemClass, active } = item;
  const attributes = attributeTexts(attributesOf(definitions, 'item'), item.attributes);
  return { code, name, baseUnitId, baseDecimals, roundMode, itemClass, active, attributes };
}

/** The item form's fields, in its order. */
export function itemFormFields(
  definitions: ItemDefinitions,
  units: readonly ItemUnit[],
): FormField<ItemDraft>[] {
  const classWords = ({ itemClass }: ItemDraft) =>
    definitions.classes.find(({ code }) => code === itemClass)?.label ??
    itemClass ??
    translate('item.field.noClass');
  return [
    coreField('code', translate('item.field.code'), ({ code }) => code),
    coreField('name', translate('item.field.name'), ({ name }) => name),
    coreField('baseUnitId', translate('item.field.baseUnit'), ({ baseUnitId }) =>
      unitWords(units, baseUnitId),
    ),
    coreField('baseDecimals', translate('item.field.baseDecimals'), ({ baseDecimals }) =>
      String(baseDecimals ?? ''),
    ),
    coreField('roundMode', translate('item.field.roundMode'), ({ roundMode }) =>
      translate(`item.field.roundMode.${roundMode}`),
    ),
    coreField('itemClass', translate('item.field.class'), classWords),
    coreField('active', translate('item.field.active'), ({ active }) => yesOrNo(active)),
    ...attributeFormFields<ItemDraft>(attributesOf(definitions, 'item')),
  ];
}

export function unitWords(units: readonly ItemUnit[], unitId: string): string {
  return textOrDash(units.find(({ id }) => id === unitId)?.code);
}
