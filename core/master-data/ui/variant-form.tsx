import { useId } from 'react';
import type {
  ItemDefinitions,
  ItemDetail,
  ItemVariantData,
  ItemVariantDetail,
} from '@loomtiq/contracts';
import {
  EntityDrawer,
  FormSection,
  ReadOnlyField,
  SwitchField,
  TextField,
  UnsavedChangesGuard,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { attributesOf } from './attribute-draft';
import type { ItemApi } from './item-api';
import { AttributeSection, ConflictOrFields, FormIntro } from './record-form-parts';
import { sendVariant } from './send-variant';
import { useFormExit } from './use-form-exit';
import { useRecordForm } from './use-record-form';
import {
  draftOfVariant,
  newVariantDraft,
  requiredOfVariant,
  variantFormFields,
  type VariantDraft,
} from './variant-draft';

export interface VariantFormProps {
  api: ItemApi;
  definitions: ItemDefinitions;
  item: ItemDetail;
  /** Null for a new variant. */
  variant: ItemVariantDetail | null;
  onSaved: () => void;
  onClose: () => void;
}

/** New variant and Edit variant, in a drawer over the item. */
export function VariantForm({
  api,
  definitions,
  item,
  variant,
  onSaved,
  onClose,
}: VariantFormProps) {
  const t = useMessages();
  const formId = useId();
  const form = useVariantForm(api, { definitions, item, variant });
  const exit = useFormExit(form, { onSaved, onCancel: onClose });
  const fields = variantFormFields(definitions);
  return (
    <>
      <EntityDrawer
        open
        mode={variant ? 'edit' : 'create'}
        width={640}
        title={variant?.code ?? t('item.variants.new')}
        formId={formId}
        // After a conflict, Save again stands beside the user's own values.
        readOnly={form.conflict !== null}
        busy={form.saving}
        onClose={exit.cancel}
      >
        <form
          id={formId}
          className="lq-form"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void exit.save();
          }}
        >
          <ConflictOrFields form={form} fields={fields} onSave={() => void exit.save()}>
            <FormIntro errors={form.errors} fields={fields} readOnly={false} />
            <VariantCoreFields form={form} isNew={form.record === null} />
            <AttributeSection
              form={form}
              attributes={attributesOf(definitions, 'variant')}
              required={requiredOfVariant(definitions, item)}
              readOnly={false}
              noteKey="item.variant.attributes.note"
            />
          </ConflictOrFields>
        </form>
      </EntityDrawer>
      <UnsavedChangesGuard
        open={exit.isAsking}
        record={variant?.code ?? t('item.variants.new')}
        onStay={exit.stay}
        onDiscard={exit.discard}
        onSave={() => void exit.save()}
      />
    </>
  );
}

function useVariantForm(
  api: ItemApi,
  { definitions, item, variant }: Pick<VariantFormProps, 'definitions' | 'item' | 'variant'>,
) {
  return useRecordForm<ItemVariantData, VariantDraft>({
    start: {
      record: variant,
      draft: variant ? draftOfVariant(variant, definitions) : newVariantDraft(definitions),
    },
    fields: variantFormFields(definitions),
    attributes: attributesOf(definitions, 'variant'),
    send: (draft, change) => sendVariant(api, draft, { itemId: item.id, ...change }),
    readLatest: async ({ id }) => {
      const latest = (await api.variants(item.id)).find((candidate) => candidate.id === id);
      return latest ? { record: latest, draft: draftOfVariant(latest, definitions) } : null;
    },
  });
}

interface VariantCoreFieldsProps {
  form: ReturnType<typeof useVariantForm>;
  /** A saved variant keeps its code. */
  isNew: boolean;
}

function VariantCoreFields({ form, isNew }: VariantCoreFieldsProps) {
  const { draft, errors, change } = form;
  return (
    <FormSection titleKey="form.section.general">
      {isNew ? (
        <VariantTextField name="code" labelKey="item.variant.field.code" required form={form} />
      ) : (
        <ReadOnlyField locked labelKey="item.variant.field.code" value={draft.code} />
      )}
      <VariantTextField name="label" labelKey="item.variant.field.label" required form={form} />
      <VariantTextField name="sku" labelKey="item.variant.field.sku" form={form} />
      <VariantTextField name="gtin" labelKey="item.variant.field.gtin" form={form} />
      {isNew ? null : (
        <SwitchField
          id="variant-active"
          labelKey="item.field.active"
          checked={draft.active}
          error={errors.byField['active']}
          onChange={(active) => {
            change('active', { active });
          }}
        />
      )}
    </FormSection>
  );
}

interface VariantTextFieldProps {
  name: 'code' | 'label' | 'sku' | 'gtin';
  labelKey: `item.variant.field.${'code' | 'label' | 'sku' | 'gtin'}`;
  required?: boolean;
  form: ReturnType<typeof useVariantForm>;
}

function VariantTextField({ name, labelKey, required = false, form }: VariantTextFieldProps) {
  return (
    <TextField
      id={`variant-${name}`}
      name={name}
      labelKey={labelKey}
      required={required}
      value={form.draft[name]}
      error={form.errors.byField[name]}
      onChange={(text) => {
        form.change(name, { [name]: text });
      }}
    />
  );
}
