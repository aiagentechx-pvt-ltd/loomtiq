import { useCallback } from 'react';
import type { ItemData, ItemDefinitions, ItemDetail } from '@loomtiq/contracts';
import {
  EntityPage,
  ErrorState,
  InlineAlert,
  LoadingState,
  UnsavedChangesGuard,
  useLoaded,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { attributesOf, requiredOf } from './attribute-draft';
import type { ItemApi } from './item-api';
import { ItemCoreFields } from './item-core-fields';
import { draftOfItem, itemFormFields, newItemDraft, type ItemDraft } from './item-draft';
import type { ItemUnit } from './item-list';
import { AttributeSection, ConflictOrFields, FormIntro } from './record-form-parts';
import { sendItem } from './send-item';
import { useFormExit, type FormExitProps } from './use-form-exit';
import { useRecordForm } from './use-record-form';

export interface ItemFormProps extends FormExitProps<ItemData> {
  api: ItemApi;
  /** Null for a new item. */
  itemId: string | null;
  units: readonly ItemUnit[];
  /** Holds `master-data.item.save`. */
  canSave: boolean;
  /** Holds `master-data.item.edit`. */
  canEdit: boolean;
}

/** New item and Edit item. The page supplies the units and says when the user wants to leave. */
export function ItemForm(props: ItemFormProps) {
  const { api, itemId } = props;
  const t = useMessages();
  const loaded = useLoaded(
    useCallback(async () => {
      const [definitions, item] = await Promise.all([
        api.definitions(),
        itemId === null ? null : api.get(itemId),
      ]);
      return { definitions, item };
    }, [api, itemId]),
  );
  if (loaded.kind === 'loading') {
    return <LoadingState />;
  }
  if (loaded.kind === 'failed') {
    return <ErrorState titleKey="list.error.load" titleVars={{ Entity: t('item.title') }} />;
  }
  if (itemId !== null && loaded.value.item === null) {
    return <p>{t('form.notFound')}</p>;
  }
  return <LoadedItemForm {...props} {...loaded.value} />;
}

type LoadedItemFormProps = ItemFormProps & {
  definitions: ItemDefinitions;
  item: ItemDetail | null;
};

function LoadedItemForm({ definitions, item, ...props }: LoadedItemFormProps) {
  const t = useMessages();
  const { api, units } = props;
  const fields = itemFormFields(definitions, units);
  const form = useRecordForm<ItemData, ItemDraft>({
    start: {
      record: item,
      draft: item ? draftOfItem(item, definitions) : newItemDraft(definitions),
    },
    fields,
    attributes: attributesOf(definitions, 'item'),
    send: (draft, change) => sendItem(api, draft, change),
    readLatest: async ({ id }) => {
      const latest = await api.get(id);
      return latest && { record: latest, draft: draftOfItem(latest, definitions) };
    },
  });
  const exit = useFormExit(form, props);
  const isNew = form.record === null;
  const readOnly = isNew ? !props.canSave : !props.canEdit;
  // Once a new item is saved, the page loads it as a saved item, and would drop what was typed.
  const isLocked = readOnly || (isNew && form.saving);
  return (
    <>
      <EntityPage
        readOnly={readOnly || form.conflict !== null}
        busy={form.saving}
        onSave={() => void exit.save()}
        onCancel={exit.cancel}
      >
        <ConflictOrFields form={form} fields={fields} onSave={() => void exit.save()}>
          <FormIntro errors={form.errors} fields={fields} readOnly={readOnly} />
          <ItemFields form={form} definitions={definitions} units={units} readOnly={isLocked} />
        </ConflictOrFields>
      </EntityPage>
      <UnsavedChangesGuard
        open={exit.isAsking}
        record={form.record?.code ?? t('item.new')}
        onStay={exit.stay}
        onDiscard={exit.discard}
        onSave={() => void exit.save()}
      />
    </>
  );
}

interface ItemFieldsProps {
  form: ReturnType<typeof useRecordForm<ItemData, ItemDraft>>;
  definitions: ItemDefinitions;
  units: readonly ItemUnit[];
  readOnly: boolean;
}

function ItemFields({ form, definitions, units, readOnly }: ItemFieldsProps) {
  const t = useMessages();
  const { draft } = form;
  const attributes = attributesOf(definitions, 'item');
  const required = requiredOf(attributes, definitions, draft.itemClass);
  const isNew = form.record === null;
  // Values on a saved item's variants can also satisfy the class, and this form does not know them.
  const missing = required.filter(
    ({ code, appliesTo }) =>
      draft.attributes[code] === '' && (isNew || !appliesTo.includes('variant')),
  );
  return (
    <>
      <ItemCoreFields
        draft={draft}
        classes={definitions.classes}
        units={units}
        isNew={isNew}
        readOnly={readOnly}
        errors={form.errors.byField}
        onChange={form.change}
      />
      {missing.length === 0 ? null : (
        <InlineAlert
          tone="warning"
          title={t('item.attributes.missing', {
            codes: missing.map(({ label }) => label).join(', '),
          })}
        />
      )}
      <AttributeSection
        form={form}
        attributes={attributes}
        required={required}
        readOnly={readOnly}
      />
    </>
  );
}
