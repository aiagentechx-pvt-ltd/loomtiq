import { useState } from 'react';
import { ActionBar, Button, DisabledReason, UnsavedChangesGuard } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { itemText } from './item-text';
import { sumOfPercentages, type RecipeDraft } from './recipe-draft';

const HUNDRED = '100';

export interface RecipeFormActionsProps {
  draft: RecipeDraft;
  /** Whether something was typed that Cancel would throw away. */
  isChanged: boolean;
  isBusy: boolean;
  /** Whether the last save has no known result yet: leaving would lose its command. */
  isLocked: boolean;
  onSave: () => void;
  onLeave: () => void;
}

/** The running sum, Cancel, and Save: turned off with the reason while a recipe by percentage is not 100. */
export function RecipeFormActions(props: RecipeFormActionsProps) {
  const { draft, isChanged, isBusy, isLocked, onSave, onLeave } = props;
  const t = useMessages();
  const [isAsked, setIsAsked] = useState(false);
  const isByPercentage = draft.basis === 'by_percentage';
  const sum = sumOfPercentages(draft.lines);
  return (
    <>
      <ActionBar
        start={
          isByPercentage ? <p role="status">{t('production.recipeForm.sum', { sum })}</p> : null
        }
      >
        <Button
          disabled={isLocked}
          onClick={() => {
            if (isChanged) {
              setIsAsked(true);
            } else {
              onLeave();
            }
          }}
        >
          {t('form.cancel')}
        </Button>
        {isByPercentage && sum !== HUNDRED ? (
          <DisabledReason primary reason={t('production.recipeForm.sum.wrong')}>
            {t('production.recipeForm.save')}
          </DisabledReason>
        ) : (
          <Button primary busy={isBusy} onClick={onSave}>
            {t('production.recipeForm.save')}
          </Button>
        )}
      </ActionBar>
      <UnsavedChangesGuard
        open={isAsked}
        record={
          draft.outputItem === null ? t('production.recipe.title') : itemText(draft.outputItem)
        }
        onStay={() => {
          setIsAsked(false);
        }}
        onDiscard={onLeave}
        onSave={() => {
          setIsAsked(false);
          onSave();
        }}
      />
    </>
  );
}
