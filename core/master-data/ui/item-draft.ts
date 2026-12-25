import type {
  AttributeInput,
  AttributeValue,
  ItemDefinitions,
  ItemDetail,
} from '@loomtiq/contracts';

type AttributeDefinition = ItemDefinitions['attributes'][number];

/** What the form holds. */
export interface ItemDraft {
  readonly code: string;
  readonly name: string;
  readonly baseUnitId: string;
  readonly baseDecimals: number | null;
  readonly roundMode: ItemDetail['roundMode'];
  readonly itemClass: string | null;
  readonly active: boolean;
  /** Every attribute's code to its text. Empty text means no value; yes or no is `true` or `false`. */
  readonly attributes: Readonly<Record<string, string>>;
}

const ATTRIBUTE_PREFIX = 'attributes.';

/** The name of an attribute's field, as the server writes it in a refusal. */
export function attributeField(code: string): string {
  return `${ATTRIBUTE_PREFIX}${code}`;
}

export function isAttributeField(field: string): boolean {
  return field.startsWith(ATTRIBUTE_PREFIX);
}

export function itemAttributes({ attributes }: ItemDefinitions): AttributeDefinition[] {
  return attributes.filter(({ appliesTo }) => appliesTo.includes('item'));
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
    attributes: textsOf(definitions, []),
  };
}

export function draftOfItem(item: ItemDetail, definitions: ItemDefinitions): ItemDraft {
  const { code, name, baseUnitId, baseDecimals, roundMode, itemClass, active } = item;
  const attributes = textsOf(definitions, item.attributes);
  return { code, name, baseUnitId, baseDecimals, roundMode, itemClass, active, attributes };
}

function textsOf(
  definitions: ItemDefinitions,
  values: readonly AttributeValue[],
): ItemDraft['attributes'] {
  return Object.fromEntries(
    itemAttributes(definitions).map(({ code, valueType, unit }) => {
      // A value saved under another type or unit than the pack has now would be read wrongly.
      const saved = values.find(
        (value) => value.code === code && value.valueType === valueType && value.unit === unit,
      );
      return [code, saved ? String(saved.value) : ''];
    }),
  );
}

/** The attributes to save: only those that changed. An emptied one clears the saved value. */
export function changedAttributes(
  definitions: ItemDefinitions,
  { draft, saved }: { draft: ItemDraft; saved: ItemDraft },
): AttributeInput[] {
  return itemAttributes(definitions).flatMap((definition) => {
    const text = (draft.attributes[definition.code] ?? '').trim();
    if (text === (saved.attributes[definition.code] ?? '').trim()) {
      return [];
    }
    return [{ code: definition.code, value: valueOf(definition, text), unit: definition.unit }];
  });
}

function valueOf({ valueType }: AttributeDefinition, text: string): AttributeInput['value'] {
  if (text === '') {
    return null;
  }
  return valueType === 'boolean' ? text === 'true' : text;
}

/** The attributes the draft's class requires of the item. */
export function requiredAttributes(
  definitions: ItemDefinitions,
  { itemClass }: ItemDraft,
): AttributeDefinition[] {
  const required = definitions.classes.find(({ code }) => code === itemClass)?.required ?? [];
  return itemAttributes(definitions).filter(({ code }) => required.includes(code));
}

/** Puts one field of another draft into this one. */
export function takeField(draft: ItemDraft, from: ItemDraft, field: string): ItemDraft {
  switch (field) {
    case 'name':
      return { ...draft, name: from.name };
    case 'active':
      return { ...draft, active: from.active };
    case 'itemClass':
      return { ...draft, itemClass: from.itemClass };
    default: {
      if (!isAttributeField(field)) {
        throw new Error(`The item form cannot put the field "${field}" back.`);
      }
      const code = field.slice(ATTRIBUTE_PREFIX.length);
      const text = from.attributes[code] ?? '';
      return { ...draft, attributes: { ...draft.attributes, [code]: text } };
    }
  }
}
