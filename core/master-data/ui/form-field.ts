import {
  attributeField,
  attributeWords,
  type AttributeDefinition,
  type AttributeTexts,
} from './attribute-draft';

/** What an item or a variant form holds. */
export interface RecordDraft {
  readonly active: boolean;
  readonly attributes: AttributeTexts;
}

/** One field of a form: its name in a refusal, its label, and how to read it and put it back. */
export interface FormField<Draft> {
  readonly name: string;
  readonly label: string;
  /** The value as a reader sees it. */
  readonly words: (draft: Draft) => string;
  /** `draft` with this field's value from another draft. */
  readonly put: (draft: Draft, from: Draft) => Draft;
}

export function coreField<Draft>(
  name: keyof Draft & string,
  label: string,
  words: (draft: Draft) => string,
): FormField<Draft> {
  return { name, label, words, put: (draft, from) => ({ ...draft, [name]: from[name] }) };
}

export function attributeFormFields<Draft extends RecordDraft>(
  attributes: readonly AttributeDefinition[],
): FormField<Draft>[] {
  return attributes.map((definition) => {
    const { code, label } = definition;
    const textOf = (draft: Draft) => draft.attributes[code] ?? '';
    return {
      name: attributeField(code),
      label,
      words: (draft) => attributeWords(definition, textOf(draft)),
      put: (draft, from) => ({
        ...draft,
        attributes: { ...draft.attributes, [code]: textOf(from) },
      }),
    };
  });
}
