import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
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
import type { LeavingProps } from './use-form-exit';
import { VariantForm } from './variant-form';

/** The page hears of unsaved changes and asks to leave as it does with the item form. */
export interface VariantsPanelProps extends LeavingProps {
  api: ItemApi;
  itemId: string;
  /** Holds `master-data.item.save`. */
  canSave: boolean;
  /** Holds `master-data.item.edit`. */
  canEdit: boolean;
}

/** The item's variants, with whose value each attribute shows. */
export function VariantsPanel(props: VariantsPanelProps) {
  const [readCount, setReadCount] = useState(0);
  const openerId = useRef<string | null>(null);
  const readAgain = useCallback(() => {
    setReadCount((count) => count + 1);
  }, []);
  // A new key reads the variants again.
  return <LoadedVariants key={readCount} {...props} openerId={openerId} readAgain={readAgain} />;
}

interface LoadedVariantsProps extends VariantsPanelProps, VariantDrawerOptions {}

function LoadedVariants({
  api,
  itemId,
  canSave,
  canEdit,
  openerId,
  readAgain,
  ...leaving
}: LoadedVariantsProps) {
  const t = useMessages();
  const loaded = useVariants(api, itemId);
  const drawer = useVariantDrawer(loaded.kind === 'ready', { openerId, readAgain });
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
    return <p>{t('form.notFound')}</p>;
  }
  return (
    <SectionCard
      title={t('item.variants.title')}
      headerEnd={
        canSave ? (
          <span id={openerIdOf('new')}>
            <Button
              onClick={() => {
                drawer.open('new');
              }}
            >
              {t('item.variants.new')}
            </Button>
          </span>
        ) : null
      }
    >
      <VariantTable
        definitions={definitions}
        variants={variants}
        onEdit={canEdit ? drawer.open : undefined}
      />
      {drawer.edited ? (
        <VariantForm
          api={api}
          definitions={definitions}
          item={item}
          variant={drawer.edited === 'new' ? null : drawer.edited}
          onSent={drawer.markStale}
          onClose={drawer.close}
          leaving={leaving}
        />
      ) : null}
    </SectionCard>
  );
}

interface VariantDrawerOptions {
  /** Around the button that opened the drawer. It gets the focus back, also after a new read. */
  openerId: RefObject<string | null>;
  readAgain: () => void;
}

/** Which variant is open, and what follows when its drawer closes: a new read, then the focus. */
function useVariantDrawer(isLoaded: boolean, { openerId, readAgain }: VariantDrawerOptions) {
  const [edited, setEdited] = useState<ItemVariantDetail | 'new' | null>(null);
  const [isStale, setIsStale] = useState(false);
  const isShown = isLoaded && edited === null;

  useEffect(() => {
    if (!isShown) {
      return;
    }
    if (isStale) {
      readAgain();
    } else if (openerId.current) {
      document.getElementById(openerId.current)?.querySelector('button')?.focus();
      openerId.current = null;
    }
  }, [isShown, isStale, openerId, readAgain]);

  return {
    edited,
    open: (variant: ItemVariantDetail | 'new') => {
      openerId.current = openerIdOf(variant);
      setEdited(variant);
    },
    close: () => {
      setEdited(null);
    },
    markStale: () => {
      setIsStale(true);
    },
  };
}

function openerIdOf(variant: ItemVariantDetail | 'new'): string {
  return variant === 'new' ? 'variant-new' : `variant-edit-${variant.id}`;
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
                <ItemStatusChips active={variant.active} />
              </td>
              {onEdit ? (
                <td id={openerIdOf(variant)}>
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
