import { useMemo, useState } from 'react';
import {
  ChoiceField,
  LockedFields,
  LookupSelect,
  QuantityField,
  SectionCard,
  Stack,
  useLoaded,
  type SelectOption,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { FormNotices } from './form-notices';
import { FormActions, type FormActionsProps } from './form-actions';
import { ItemField } from './item-field';
import { itemText } from './item-text';
import {
  blankRecipe,
  draftOf,
  onBasis,
  recipeBases,
  sumOfPercentages,
  type RecipeDraft,
} from './recipe-draft';
import { RecipeLinesTable } from './recipe-lines-table';
import type { Translate } from './refusal-words';
import { RecipeOutputsTable } from './recipe-outputs-table';
import { rememberedSearch, type FindItems } from './use-item-search';
import { useSaveRecipe, type SaveRecipeOptions } from './use-save-recipe';

const HUNDRED = '100';

/** The active units, by code. Keep the function the same between renders. */
export type LoadUnits = () => Promise<readonly SelectOption<string>[]>;

/** What the host lends the form to choose from. */
export interface RecipeWriting {
  findItems: FindItems;
  loadUnits: LoadUnits;
}

export interface RecipeVersionFormProps extends SaveRecipeOptions, RecipeWriting {
  onCancel: () => void;
}

interface FieldsProps {
  draft: RecipeDraft;
  problems: Readonly<Record<string, string>>;
  units: readonly SelectOption<string>[];
  findItems: FindItems;
  onChange: (change: Partial<RecipeDraft>) => void;
}

function BatchField({ draft, problems, units, onChange }: FieldsProps) {
  const chooseUnit = (batchUnit: string) => {
    onChange({ batchUnit });
  };
  if (draft.basis === 'by_percentage') {
    return (
      <LookupSelect
        labelKey="production.recipeForm.batchUnit"
        name="batchUnit"
        required
        value={draft.batchUnit}
        options={[...units]}
        error={problems['batchUnit']}
        onChange={chooseUnit}
      />
    );
  }
  return (
    <QuantityField
      labelKey="production.recipeForm.baseBatch"
      name="baseBatch"
      required
      value={draft.baseBatch}
      unitId={draft.batchUnit}
      units={units}
      error={problems['baseBatch'] ?? problems['batchUnit']}
      onChange={(baseBatch) => {
        onChange({ baseBatch });
      }}
      onUnitChange={chooseUnit}
    />
  );
}

function BasisFields(props: FieldsProps & { isNew: boolean }) {
  const { draft, problems, findItems, onChange, isNew } = props;
  const t = useMessages();
  const { outputItem } = draft;
  return (
    <SectionCard title={nameOf(draft, t)}>
      <div className="lq-form-grid">
        {isNew ? (
          <ItemField
            itemLabelKey="production.recipeForm.outputItem"
            variantLabelKey="production.recipeForm.outputVariant"
            item={outputItem}
            variantId={draft.outputVariantId}
            findItems={findItems}
            itemProblem={problems['outputItem']}
            variantProblem={problems['outputVariant']}
            onChange={({ item, variantId }) => {
              const isOtherItem = item.id !== outputItem?.id;
              onChange({
                outputItem: item,
                outputVariantId: variantId,
                ...(isOtherItem ? { batchUnit: item.baseUnit ?? '' } : {}),
              });
            }}
          />
        ) : null}
        <ChoiceField
          labelKey="production.recipe.basis"
          name="basis"
          required
          value={draft.basis}
          options={recipeBases.map((basis) => ({
            value: basis,
            label: t(`production.recipe.basis.${basis}`),
          }))}
          onChange={(chosen) => {
            onChange(onBasis(draft, recipeBases.find((known) => known === chosen) ?? draft.basis));
          }}
        />
        <BatchField {...props} />
      </div>
    </SectionCard>
  );
}

/** The item the recipe makes, once it is chosen. */
function nameOf({ outputItem }: RecipeDraft, t: Translate): string {
  return outputItem === null ? t('production.recipe.title') : itemText(outputItem);
}

/** The running sum of a recipe by percentage, which can only be saved at exactly 100. */
function sumState(
  { basis, lines }: RecipeDraft,
  t: Translate,
): Pick<FormActionsProps, 'status' | 'blockedReason'> {
  if (basis === 'by_quantity') {
    return {};
  }
  const sum = sumOfPercentages(lines);
  return {
    status: t('production.recipeForm.sum', { sum }),
    blockedReason: sum === HUNDRED ? undefined : t('production.recipeForm.sum.wrong'),
  };
}

/** Writes a recipe version, by quantity or by percentage. A refusal stays at its field with what was typed. */
export function RecipeVersionForm(props: RecipeVersionFormProps) {
  const { startsFrom, findItems, loadUnits, onCancel } = props;
  const t = useMessages();
  const [opened] = useState(() =>
    startsFrom === null ? blankRecipe() : draftOf(startsFrom.version),
  );
  const [draft, setDraft] = useState(opened);
  const searchItems = useMemo(() => rememberedSearch(findItems), [findItems]);
  const units = useLoaded(loadUnits);
  const { save, problems, isBusy, isLocked } = useSaveRecipe(props);
  const fields: FieldsProps = {
    draft,
    problems: problems.places,
    units: units.kind === 'ready' ? units.value : [],
    findItems: searchItems,
    onChange: (change) => {
      setDraft((before) => ({ ...before, ...change }));
    },
  };

  return (
    <Stack>
      <FormNotices summary={problems.summary} hasNoUnits={units.kind === 'failed'} />
      <LockedFields isLocked={isLocked}>
        <Stack>
          <BasisFields {...fields} isNew={startsFrom === null} />
          <RecipeLinesTable
            {...fields}
            lines={draft.lines}
            basis={draft.basis}
            onChange={(lines) => {
              fields.onChange({ lines });
            }}
          />
          <RecipeOutputsTable
            {...fields}
            outputs={draft.outputs}
            mainItem={draft.outputItem}
            basis={draft.basis}
            onChange={(outputs) => {
              fields.onChange({ outputs });
            }}
          />
        </Stack>
      </LockedFields>
      <FormActions
        saveKey="production.recipeForm.save"
        record={nameOf(draft, t)}
        {...sumState(draft, t)}
        isChanged={draft !== opened}
        isBusy={isBusy}
        isLocked={isLocked}
        onSave={() => {
          save(draft);
        }}
        onLeave={onCancel}
      />
    </Stack>
  );
}
