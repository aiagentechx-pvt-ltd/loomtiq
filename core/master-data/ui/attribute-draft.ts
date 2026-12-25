import type { AttributeInput, AttributeValue, ItemDefinitions } from '@loomtiq/contracts';
import { formatPlainDate } from '@loomtiq/ui/form';
import { translate } from '@loomtiq/ui/shell';

export type AttributeDefinition = ItemDefinitions['attributes'][number];

/** Attribute code to its text. Empty text means no value; yes or no is `true` or `false`. */
export type AttributeTexts = Readonly<Record<string, string>>;

const ATTRIBUTE_PREFIX = 'attributes.';

/** The name of an attribute's field, as the server writes it in a refusal. */
export function attributeField(code: string): string {
  return `${ATTRIBUTE_PREFIX}${code}`;
}

export function isAttributeField(field: string): boolean {
  return field.startsWith(ATTRIBUTE_PREFIX);
}

export function attributesOf(
  { attributes }: ItemDefinitions,
  owner: AttributeDefinition['appliesTo'][number],
): AttributeDefinition[] {
  return attributes.filter(({ appliesTo }) => appliesTo.includes(owner));
}

/** The attributes the class requires, of those given. */
export function requiredOf(
  attributes: readonly AttributeDefinition[],
  { classes }: ItemDefinitions,
  itemClass: string | null,
): AttributeDefinition[] {
  const required = classes.find(({ code }) => code === itemClass)?.required ?? [];
  return attributes.filter(({ code }) => required.includes(code));
}

/** A text for every attribute given, so that a form has a field for each. */
export function attributeTexts(
  attributes: readonly AttributeDefinition[],
  values: readonly AttributeValue[],
): AttributeTexts {
  return Object.fromEntries(
    attributes.map(({ code, valueType, unit }) => {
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
  attributes: readonly AttributeDefinition[],
  { texts, savedTexts }: { texts: AttributeTexts; savedTexts: AttributeTexts },
): AttributeInput[] {
  return attributes.flatMap((definition) => {
    const { code, unit } = definition;
    const text = (texts[code] ?? '').trim();
    if (text === (savedTexts[code] ?? '').trim()) {
      return [];
    }
    return [{ code, value: valueOf(definition, text), unit }];
  });
}

function valueOf({ valueType }: AttributeDefinition, text: string): AttributeInput['value'] {
  if (text === '') {
    return null;
  }
  return valueType === 'boolean' ? text === 'true' : text;
}

/** An attribute's text as a reader sees it. */
export function attributeWords(
  { valueType, unit, allowedValues }: AttributeDefinition,
  text: string,
): string {
  if (text === '') {
    return translate('form.notSet');
  }
  switch (valueType) {
    case 'text':
      return text;
    case 'decimal':
      return `${text} ${unit ?? ''}`;
    case 'date':
      return formatPlainDate(text);
    case 'boolean':
      return yesOrNo(text === 'true');
    case 'enumerated':
      return allowedValues.find(({ value }) => value === text)?.label ?? text;
  }
}

export function yesOrNo(yes: boolean): string {
  return translate(yes ? 'item.attributes.yes' : 'item.attributes.no');
}
