import { useMemo, useState } from 'react';
import {
  saveProductionOrderCommandSchema,
  type ProductionOrder,
  type SaveProductionOrderCommand,
} from '@loomtiq/contracts';
import {
  LockedFields,
  PlainDateField,
  QuantityField,
  SectionCard,
  Stack,
  useLoaded,
  type SelectOption,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { FormNotices } from './form-notices';
import { FormActions } from './form-actions';
import { ItemField } from './item-field';
import { blankOrder, draftOfOrder, orderBody, type OrderDraft } from './order-draft';
import { orderProblems } from './order-problems';
import { PackedItemsTable } from './packed-items-table';
import { changeOfItem } from './picked-item';
import { PlaceField, type FindPlaces } from './place-field';
import type { ProductionApi } from './production-api';
import { RecipeVersionField } from './recipe-version-field';
import type { RecipeWriting } from './recipe-version-form';
import { useFormCommand } from './use-form-command';
import { rememberedSearch, type FindItems } from './use-item-search';
import { usePublishedVersions } from './use-published-versions';

/** What the host lends the form to choose from. */
export interface OrderWriting extends RecipeWriting {
  findPlaces: FindPlaces;
}

export interface OrderFormProps extends OrderWriting {
  api: Pick<ProductionApi, 'recipes' | 'recipe' | 'saveOrder'>;
  /** The draft to write over, or null for a new order. */
  saved: ProductionOrder | null;
  onSaved: (orderId: string) => void;
  onCancel: () => void;
}

interface HeaderFieldsProps extends Pick<OrderFormProps, 'findPlaces'> {
  draft: OrderDraft;
  published: ReturnType<typeof usePublishedVersions>;
  units: readonly SelectOption<string>[];
  findItems: FindItems;
  problems: Readonly<Record<string, string>>;
  onChange: (change: Partial<OrderDraft>) => void;
}

function WhereAndWhenFields({ draft, findPlaces, problems, onChange }: HeaderFieldsProps) {
  return (
    <>
      <PlaceField
        place={draft.place}
        findPlaces={findPlaces}
        problem={problems['place']}
        onChange={(place) => {
          onChange({ place });
        }}
      />
      <PlainDateField
        labelKey="production.orderForm.neededBy"
        name="neededBy"
        required
        value={draft.neededBy}
        error={problems['neededBy']}
        onChange={(neededBy) => {
          onChange({ neededBy: neededBy ?? '' });
        }}
      />
    </>
  );
}

function HeaderFields(props: HeaderFieldsProps) {
  const { draft, published, units, findItems, problems, onChange } = props;
  const t = useMessages();
  return (
    <SectionCard title={t('production.orderForm.whatToMake')}>
      <div className="lq-form-grid">
        <ItemField
          itemLabelKey="production.orderForm.item"
          variantLabelKey="production.orderForm.variant"
          item={draft.item}
          variantId={draft.variantId}
          findItems={findItems}
          itemProblem={problems['item']}
          variantProblem={problems['variant']}
          onChange={(chosen) => {
            onChange({ ...changeOfItem(draft.item, chosen), recipeVersionId: '' });
          }}
        />
        <RecipeVersionField
          published={published}
          hasItem={draft.item !== null}
          chosenId={draft.recipeVersionId}
          problem={problems['version']}
          onChange={(recipeVersionId) => {
            onChange({ recipeVersionId });
          }}
        />
        <QuantityField
          labelKey="production.orderForm.quantity"
          name="quantity"
          required
          value={draft.quantity}
          unitId={draft.unit}
          units={units}
          error={problems['quantity']}
          onChange={(quantity) => {
            onChange({ quantity });
          }}
          onUnitChange={(unit) => {
            onChange({ unit });
          }}
        />
        <WhereAndWhenFields {...props} />
      </div>
    </SectionCard>
  );
}

/** Drafts an order, or writes a draft over. A refusal stays at its field with what was typed. */
export function OrderForm(props: OrderFormProps) {
  const { api, saved, findItems, loadUnits, findPlaces, onSaved, onCancel } = props;
  const t = useMessages();
  const [opened] = useState(() => (saved === null ? blankOrder : draftOfOrder(saved)));
  const [typed, setTyped] = useState(opened);
  const searchItems = useMemo(() => rememberedSearch(findItems), [findItems]);
  const units = useLoaded(loadUnits);
  const published = usePublishedVersions(api, typed);
  const draft = { ...typed, recipeVersionId: usableVersionOf(typed, published.versions) };
  const { save, problems, isBusy, isLocked } = useFormCommand({
    schema: saveProductionOrderCommandSchema,
    send: (command: SaveProductionOrderCommand) => api.saveOrder(command),
    onDone: ({ orderId }) => {
      onSaved(orderId);
    },
    problemReader: orderProblems,
    rowKeys: draft.packed.map(({ key }) => key),
  });
  const change = (part: Partial<OrderDraft>) => void setTyped((before) => ({ ...before, ...part }));

  return (
    <Stack>
      <FormNotices summary={problems.summary} hasNoUnits={units.kind === 'failed'} />
      <LockedFields isLocked={isLocked}>
        <Stack>
          <HeaderFields
            draft={draft}
            published={published}
            units={units.kind === 'ready' ? units.value : []}
            findItems={searchItems}
            findPlaces={findPlaces}
            problems={problems.places}
            onChange={change}
          />
          <PackedItemsTable
            packed={draft.packed}
            findItems={searchItems}
            problems={problems.places}
            onChange={(packed) => {
              change({ packed });
            }}
          />
        </Stack>
      </LockedFields>
      <FormActions
        saveKey="production.orderForm.save"
        record={t('production.order.title.draft')}
        isChanged={typed !== opened}
        isBusy={isBusy}
        isLocked={isLocked}
        onSave={() => {
          save(orderBody(draft, saved));
        }}
        onLeave={onCancel}
      />
    </Stack>
  );
}

/**
 * The chosen version while it can still be used. Only a new choice is made by itself, when there is
 * one version: a draft whose version was retired asks the person, because another one has other materials.
 */
function usableVersionOf(
  { recipeVersionId }: OrderDraft,
  versions: readonly { recipeVersionId: string }[],
): string {
  if (versions.some((version) => version.recipeVersionId === recipeVersionId)) {
    return recipeVersionId;
  }
  const [newest] = versions;
  const isOnlyChoice = recipeVersionId === '' && versions.length === 1;
  return isOnlyChoice && newest !== undefined ? newest.recipeVersionId : '';
}
