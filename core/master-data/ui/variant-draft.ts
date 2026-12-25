import type { ItemDefinitions, ItemDetail, ItemVariantDetail } from '@loomtiq/contracts';
import { textOrDash } from '@loomtiq/ui/form';
import { translate } from '@loomtiq/ui/shell';
import {
  attributesOf,
  attributeTexts,
  requiredOf,
  yesOrNo,
  type AttributeDefinition,
} from './attribute-draft';
import { attributeFormFields, coreField, type FormField, type RecordDraft } from './form-field';

/** What the variant form holds. Its attributes are the variant's own, not those of its item. */
export interface VariantDraft extends RecordDraft {
  readonly code: string;
  readonly label: string;
  /** Empty means none, as for the GTIN. */
  readonly sku: string;
  readonly gtin: string;
}

export function newVariantDraft(definitions: ItemDefinitions): VariantDraft {
  const attributes = attributeTexts(attributesOf(definitions, 'variant'), []);
  return { code: '', label: '', sku: '', gtin: '', active: true, attributes };
}

export function draftOfVariant(
  { code, label, sku, gtin, active, attributes }: ItemVariantDetail,
  definitions: ItemDefinitions,
): VariantDraft {
  const own = attributes.filter(({ from }) => from === 'variant');
  return {
    code,
    label,
    sku: sku ?? '',
    gtin: gtin ?? '',
    active,
    attributes: attributeTexts(attributesOf(definitions, 'variant'), own),
  };
}

/** The variant form's fields, in its order. */
export function variantFormFields(definitions: ItemDefinitions): FormField<VariantDraft>[] {
  return [
    coreField('code', translate('item.variant.field.code'), ({ code }) => code),
    coreField('label', translate('item.variant.field.label'), ({ label }) => label),
    coreField('sku', translate('item.variant.field.sku'), ({ sku }) => textOrDash(sku)),
    coreField('gtin', translate('item.variant.field.gtin'), ({ gtin }) => textOrDash(gtin)),
    coreField('active', translate('item.field.active'), ({ active }) => yesOrNo(active)),
    ...attributeFormFields<VariantDraft>(attributesOf(definitions, 'variant')),
  ];
}

/**
 * What the variant must have itself: the class requires it and the item has no value to give.
 * Repeats `missingRequired` (`domain/required-attributes.ts`) for one variant, to mark the fields.
 */
export function requiredOfVariant(
  definitions: ItemDefinitions,
  { itemClass, attributes }: ItemDetail,
): AttributeDefinition[] {
  const itemTexts = attributeTexts(attributesOf(definitions, 'item'), attributes);
  return requiredOf(attributesOf(definitions, 'variant'), definitions, itemClass).filter(
    ({ code }) => !itemTexts[code],
  );
}
