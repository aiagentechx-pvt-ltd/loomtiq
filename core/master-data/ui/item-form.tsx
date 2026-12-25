import { useCallback } from 'react';
import type { ItemDefinitions, ItemDetail } from '@loomtiq/contracts';
import {
  EntityPage,
  ErrorState,
  FormSection,
  InlineAlert,
  LoadingState,
  UnsavedChangesGuard,
  useLoaded,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { AttributeFields } from './attribute-fields';
import type { ItemApi } from './item-api';
import { ItemConflictView } from './item-conflict';
import { ItemCoreFields } from './item-core-fields';
import { itemAttributes, requiredAttributes } from './item-draft';
import { itemFields } from './item-field-labels';
import type { ItemUnit } from './item-list';
import type { ItemFormErrors } from './item-refusal';
import { useFormExit, type FormExitProps } from './use-form-exit';
import { useItemForm } from './use-item-form';

export interface ItemFormProps extends FormExitProps {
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
  const form = useItemForm(props.api, { definitions, item });
  const exit = useFormExit(form, props);
  const readOnly = form.item === null ? !props.canSave : !props.canEdit;
  return (
    <>
      <EntityPage
        readOnly={readOnly || form.conflict !== null}
        busy={form.saving}
        onSave={() => void exit.save()}
        onCancel={exit.cancel}
      >
        <ItemFields
          definitions={definitions}
          form={form}
          units={props.units}
          readOnly={readOnly}
          onSave={() => void exit.save()}
        />
      </EntityPage>
      <UnsavedChangesGuard
        open={exit.isAsking}
        record={form.item?.code ?? t('item.new')}
        onStay={exit.stay}
        onDiscard={exit.discard}
        onSave={() => void exit.save()}
      />
    </>
  );
}

interface ItemFieldsProps {
  definitions: ItemDefinitions;
  form: ReturnType<typeof useItemForm>;
  units: readonly ItemUnit[];
  readOnly: boolean;
}

/** The fields, with the user's own values beside them after a version conflict. */
function ItemFields({ onSave, ...fields }: ItemFieldsProps & { onSave: () => void }) {
  const { definitions, form } = fields;
  const { conflict } = form;
  if (!conflict) {
    return <EditableFields {...fields} />;
  }
  return (
    <ItemConflictView
      definitions={definitions}
      conflict={conflict}
      onReapply={(names) => {
        form.reapply(conflict.yours, names);
      }}
      onSave={onSave}
    >
      <EditableFields {...fields} />
    </ItemConflictView>
  );
}

function EditableFields({ definitions, form, units, readOnly }: ItemFieldsProps) {
  const t = useMessages();
  const { draft, errors } = form;
  const attributes = itemAttributes(definitions);
  const required = requiredAttributes(definitions, draft);
  const isNew = form.item === null;
  // Values on a saved item's variants can also satisfy the class, and this form does not know them.
  const missing = required.filter(
    ({ code, appliesTo }) =>
      draft.attributes[code] === '' && (isNew || !appliesTo.includes('variant')),
  );
  return (
    <>
      <ErrorSummary errors={errors} definitions={definitions} />
      <p className="lq-form-legend">{t('form.required.legend')}</p>
      {readOnly ? <p className="lq-form-legend">{t('form.readOnly')}</p> : null}
      <ItemCoreFields
        draft={draft}
        classes={definitions.classes}
        units={units}
        isNew={isNew}
        readOnly={readOnly}
        errors={errors.byField}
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
      {attributes.length === 0 ? null : (
        <FormSection titleKey="item.attributes.title">
          <AttributeFields
            definitions={attributes}
            texts={draft.attributes}
            requiredCodes={required.map(({ code }) => code)}
            errors={errors.byField}
            readOnly={readOnly}
            onChange={form.changeAttribute}
          />
        </FormSection>
      )}
    </>
  );
}

interface ErrorSummaryProps {
  errors: ItemFormErrors;
  definitions: ItemDefinitions;
}

function ErrorSummary({ errors: { byField, others }, definitions }: ErrorSummaryProps) {
  const t = useMessages();
  const refused = itemFields(definitions).filter(({ name }) => byField[name]);
  return refused.length + others.length === 0 ? null : (
    <div className="lq-form-summary" role="alert">
      {refused.length === 0 ? null : <p>{t('form.validation.summary')}</p>}
      <ul>
        {[...new Set(others)].map((message) => (
          <li key={message}>{message}</li>
        ))}
        {refused.map(({ name, label }) => (
          <li key={name}>{`${label}: ${byField[name] ?? ''}`}</li>
        ))}
      </ul>
    </div>
  );
}
