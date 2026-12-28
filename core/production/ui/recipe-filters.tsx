import { recipeVersionStatuses, type RecipeListQuery } from '@loomtiq/contracts';
import { LookupSelect } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { ItemFilter } from './item-filter';
import type { PickedItem } from './picked-item';
import type { FindItems } from './use-item-search';

export interface RecipeFilterValues {
  outputItem: PickedItem | null;
  status: RecipeListQuery['status'];
}

export const noRecipeFilters: RecipeFilterValues = { outputItem: null, status: undefined };

export interface RecipeFiltersProps {
  values: RecipeFilterValues;
  findItems: FindItems | undefined;
  onChange: (values: RecipeFilterValues) => void;
}

/** The output item and the status that narrow the list of recipes. */
export function RecipeFilters({ values, findItems, onChange }: RecipeFiltersProps) {
  const t = useMessages();
  const allLabel = t('production.filter.all');
  return (
    <div className="lq-form-grid">
      {findItems === undefined ? null : (
        <ItemFilter
          labelKey="production.recipes.filter.item"
          name="outputItemId"
          allLabel={allLabel}
          chosen={values.outputItem}
          findItems={findItems}
          onChoose={(outputItem) => {
            onChange({ ...values, outputItem });
          }}
        />
      )}
      <LookupSelect
        labelKey="production.recipes.filter.status"
        name="status"
        filter
        placeholder={allLabel}
        value={values.status ?? ''}
        options={[
          { value: '', label: allLabel },
          ...recipeVersionStatuses.map((status) => ({
            value: status,
            label: t(`production.recipe.status.${status}`),
          })),
        ]}
        onChange={(chosen) => {
          onChange({ ...values, status: recipeVersionStatuses.find((known) => known === chosen) });
        }}
      />
    </div>
  );
}
