import { useCallback, useState } from 'react';
import type { ItemDefinitions, ItemVariantDetail } from '@loomtiq/contracts';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  PlanTableCard,
  SectionCard,
  StatusChip,
  textOrDash,
  useLoaded,
} from '@loomtiq/ui/form';
import { Button, useMessages } from '@loomtiq/ui/shell';
import { attributesOf, attributeTexts, attributeWords } from './attribute-draft';
import type { ItemApi } from './item-api';
import { ItemStatusChips } from './item-chips';
import { VariantForm } from './variant-form';

export interface VariantsPanelProps {
  api: ItemApi;
  itemId: string;
  /** Holds `master-data.item.save`. */
  canSave: boolean;
  /** Holds `master-data.item.edit`. */
  canEdit: boolean;
}

/** The item's variants, with whose value each attribute shows. */
export function VariantsPanel(props: VariantsPanelProps) {
  const [saveCount, setSaveCount] = useState(0);
  return (
    <LoadedVariants
      // A new key reads the variants again.
      key={saveCount}
      {...props}
      onSaved={() => {
        setSaveCount((count) => count + 1);
      }}
    />
  );
}

function LoadedVariants({
  api,
  itemId,
  canSave,
  canEdit,
  onSaved,
}: VariantsPanelProps & { onSaved: () => void }) {
  const t = useMessages();
  const [edited, setEdited] = useState<ItemVariantDetail | 'new' | null>(null);
  const loaded = useVariants(api, itemId);
  if (loaded.kind === 'loading') {
    return <LoadingState />;
  }
  if (loaded.kind === 'failed') {
    return (
      <ErrorState titleKey="list.error.load" titleVars={{ Entity: t('item.variants.title') }} />
    );
  }
  const { definitions, item, variants } = loaded.value;
  if (!item) {
    return null;
  }
  return (
    <SectionCard
      title={t('item.variants.title')}
      headerEnd={
        canSave ? (
          <Button
            onClick={() => {
              setEdited('new');
            }}
          >
            {t('item.variants.new')}
          </Button>
        ) : null
      }
    >
      <VariantTable
        definitions={definitions}
        variants={variants}
        onEdit={canEdit ? setEdited : undefined}
      />
      {edited ? (
        <VariantForm
          api={api}
          definitions={definitions}
          item={item}
          variant={edited === 'new' ? null : edited}
          onSaved={onSaved}
          onClose={() => {
            setEdited(null);
          }}
        />
      ) : null}
    </SectionCard>
  );
}

function useVariants(api: ItemApi, itemId: string) {
  return useLoaded(
    useCallback(async () => {
      const [definitions, item, variants] = await Promise.all([
        api.definitions(),
        api.get(itemId),
        api.variants(itemId),
      ]);
      return { definitions, item, variants };
    }, [api, itemId]),
  );
}

interface VariantTableProps {
  definitions: ItemDefinitions;
  variants: readonly ItemVariantDetail[];
  /** Left out when the user may not edit. */
  onEdit?: (variant: ItemVariantDetail) => void;
}

function VariantTable({ definitions, variants, onEdit }: VariantTableProps) {
  const t = useMessages();
  if (variants.length === 0) {
    return <EmptyState kind="nothing-yet" titleKey="item.variants.none" compact />;
  }
  return (
    <PlanTableCard label={t('item.variants.title')}>
      <table className="lq-plan-table" aria-label={t('item.variants.title')}>
        <thead>
          <tr>
            <th scope="col">{t('item.variant.field.code')}</th>
            <th scope="col">{t('item.variant.field.label')}</th>
            <th scope="col">{t('item.variant.field.sku')}</th>
            <th scope="col">{t('item.variant.field.gtin')}</th>
            <th scope="col">{t('item.attributes.title')}</th>
            <th scope="col">{t('item.col.status')}</th>
            {onEdit ? <th scope="col" aria-label={t('list.edit')} /> : null}
          </tr>
        </thead>
        <tbody>
          {variants.map((variant) => (
            <tr key={variant.id}>
              <td>{variant.code}</td>
              <td>{variant.label}</td>
              <td>{textOrDash(variant.sku)}</td>
              <td>{textOrDash(variant.gtin)}</td>
              <td>
                <VariantValues definitions={definitions} variant={variant} />
              </td>
              <td>
                <ItemStatusChips active={variant.active} incomplete={false} />
              </td>
              {onEdit ? (
                <td>
                  <Button
                    size="small"
                    aria-label={`${t('list.edit')} ${variant.code}`}
                    onClick={() => {
                      onEdit(variant);
                    }}
                  >
                    {t('list.edit')}
                  </Button>
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </PlanTableCard>
  );
}

interface VariantValuesProps {
  definitions: ItemDefinitions;
  variant: ItemVariantDetail;
}

/** Each value with its owner in words. */
function VariantValues({ definitions, variant }: VariantValuesProps) {
  const t = useMessages();
  const attributes = attributesOf(definitions, 'variant');
  const texts = attributeTexts(attributes, variant.attributes);
  const shown = attributes.filter(({ code }) => texts[code]);
  if (shown.length === 0) {
    return textOrDash(null);
  }
  return shown.map((definition) => {
    const { code, label } = definition;
    const isOwn = variant.attributes.some(
      (value) => value.code === code && value.from === 'variant',
    );
    return (
      <div key={code}>
        {`${label}: ${attributeWords(definition, texts[code] ?? '')} `}
        <StatusChip tone="neutral">
          {t(isOwn ? 'item.variant.from.variant' : 'item.variant.from.item')}
        </StatusChip>
      </div>
    );
  });
}
