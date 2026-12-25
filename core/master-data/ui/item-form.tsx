import { useCallback, useEffect, useRef, useState } from 'react';
import type { ItemData, ItemDefinitions, ItemDetail } from '@loomtiq/contracts';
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
import type { ItemUnit } from './item-list';
import type { ItemFormErrors } from './item-refusal';
import { useItemForm } from './use-item-form';

export interface ItemFormProps {
  api: ItemApi;
  /** Null for a new item. */
  itemId: string | null;
  units: readonly ItemUnit[];
  /** Holds `master-data.item.save`. */
  canSave: boolean;
  /** Holds `master-data.item.edit`. */
  canEdit: boolean;
  onDirtyChange?: (dirty: boolean) => void;
  onSaved: (item: ItemData) => void;
  onCancel: () => void;
  /** The user asked for another page while the form has changes. */
  leaving?: boolean;
  onLeavingStay?: () => void;
  onLeavingLeave?: () => void;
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
  const [closing, setClosing] = useState(false);
  const readOnly = form.item === null ? !props.canSave : !props.canEdit;
  const reportDirty = useDirtyReport(form.dirty, props.onDirtyChange);

  async function save() {
    const saved = await form.save();
    if (saved) {
      moveOn(() => {
        props.onSaved(saved);
      });
    } else {
      stay();
    }
  }

  function moveOn(next: () => void) {
    setClosing(false);
    // The page may move on at once, before it hears that nothing is unsaved.
    reportDirty(false);
    if (props.leaving) {
      props.onLeavingLeave?.();
    } else {
      next();
    }
  }

  function stay() {
    setClosing(false);
    props.onLeavingStay?.();
  }

  return (
    <>
      <EntityPage
        readOnly={readOnly || form.conflict !== null}
        busy={form.saving}
        onSave={() => void save()}
        onCancel={form.dirty ? () => setClosing(true) : props.onCancel}
      >
        <ItemFields
          definitions={definitions}
          form={form}
          units={props.units}
          readOnly={readOnly}
          onSave={() => void save()}
        />
      </EntityPage>
      <UnsavedChangesGuard
        open={closing || props.leaving === true}
        record={form.item?.code ?? t('item.new')}
        onStay={stay}
        onDiscard={() => {
          moveOn(props.onCancel);
        }}
        onSave={() => void save()}
      />
    </>
  );
}

/** Tells the page whether there are changes, and returns the way to tell it at once. */
function useDirtyReport(dirty: boolean, onDirtyChange: ItemFormProps['onDirtyChange']) {
  const latest = useRef(onDirtyChange);
  latest.current = onDirtyChange;
  useEffect(() => {
    latest.current?.(dirty);
  }, [dirty]);
  return (changed: boolean) => {
    latest.current?.(changed);
  };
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
  const missing = required.filter(({ code }) => draft.attributes[code] === '');
  return (
    <>
      <ErrorSummary errors={errors} />
      <p className="lq-form-legend">{t('form.required.legend')}</p>
      {readOnly ? <p className="lq-form-legend">{t('form.readOnly')}</p> : null}
      <ItemCoreFields
        draft={draft}
        classes={definitions.classes}
        units={units}
        isNew={form.item === null}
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

function ErrorSummary({ errors: { byField, others } }: { errors: ItemFormErrors }) {
  const t = useMessages();
  const messages = [...others, ...Object.values(byField)];
  return messages.length === 0 ? null : (
    <div className="lq-form-summary" role="alert">
      {others.length === messages.length ? null : <p>{t('form.validation.summary')}</p>}
      <ul>
        {messages.map((message) => (
          <li key={message}>{message}</li>
        ))}
      </ul>
    </div>
  );
}
