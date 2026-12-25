import type { ReactNode } from 'react';
import type { ItemDefinitions } from '@loomtiq/contracts';
import { diffConflict, formatPlainDate, SaveConflictView } from '@loomtiq/ui/form';
import { translate } from '@loomtiq/ui/shell';
import { attributeField, itemAttributes, type ItemDraft } from './item-draft';
import type { ItemConflict } from './use-item-form';

export interface ItemConflictViewProps {
  definitions: ItemDefinitions;
  conflict: ItemConflict;
  onReapply: (fields: readonly string[]) => void;
  onSave: () => void;
  /** The form's fields, with the latest saved values. */
  children: ReactNode;
}

/** Someone else saved first: their values in the form, and the user's own beside them. */
export function ItemConflictView({
  definitions,
  conflict,
  onReapply,
  onSave,
  children,
}: ItemConflictViewProps) {
  const labels = [
    { name: 'name', label: translate('item.field.name') },
    { name: 'active', label: translate('item.field.active') },
    { name: 'itemClass', label: translate('item.field.class') },
    ...itemAttributes(definitions).map(({ code, label }) => ({
      name: attributeField(code),
      label,
    })),
  ];
  const fields = diffConflict({
    loaded: wordsOf(conflict.loaded, definitions),
    draft: wordsOf(conflict.yours, definitions),
    server: wordsOf(conflict.latest, definitions),
    fields: labels,
  });
  return (
    <SaveConflictView
      changedBy={conflict.changedBy.displayName}
      changedAt={conflict.changedAt}
      fields={fields}
      onReapply={(field) => {
        onReapply([field]);
      }}
      onReapplyAll={() => {
        onReapply(fields.filter(({ userEdited }) => userEdited).map(({ id }) => id));
      }}
      onSave={onSave}
    >
      {children}
    </SaveConflictView>
  );
}

/** What each field that can change says to a reader, by field name. */
function wordsOf(draft: ItemDraft, definitions: ItemDefinitions): Record<string, string> {
  const itemClass = definitions.classes.find(({ code }) => code === draft.itemClass);
  return {
    name: draft.name,
    active: yesOrNo(draft.active),
    itemClass: itemClass?.label ?? draft.itemClass ?? translate('item.field.noClass'),
    ...Object.fromEntries(
      itemAttributes(definitions).map((definition) => [
        attributeField(definition.code),
        attributeWords(definition, draft.attributes[definition.code] ?? ''),
      ]),
    ),
  };
}

function attributeWords(
  { valueType, unit, allowedValues }: ItemDefinitions['attributes'][number],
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

function yesOrNo(yes: boolean): string {
  return translate(yes ? 'item.attributes.yes' : 'item.attributes.no');
}
