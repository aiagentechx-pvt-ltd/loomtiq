import { InlineAlert, LookupSelect } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { usePublishedVersions } from './use-published-versions';

export interface RecipeVersionFieldProps {
  published: ReturnType<typeof usePublishedVersions>;
  /** Whether an item to make is chosen; there is no version to offer before that. */
  hasItem: boolean;
  chosenId: string;
  problem: string | undefined;
  onChange: (recipeVersionId: string) => void;
}

/** The recipe version the order copies. Only published ones are offered. */
export function RecipeVersionField(props: RecipeVersionFieldProps) {
  const { published, hasItem, chosenId, problem, onChange } = props;
  const { kind, versions } = published;
  const t = useMessages();
  const hasNone = hasItem && kind === 'ready' && versions.length === 0;
  return (
    <div>
      <LookupSelect
        labelKey="production.orderForm.version"
        name="recipeVersionId"
        required
        value={chosenId}
        loading={kind === 'loading'}
        disabled={versions.length === 0}
        options={versions.map(({ recipeVersionId, versionNumber }) => ({
          value: recipeVersionId,
          label: t('production.recipe.version', { number: versionNumber }),
        }))}
        hint={hasNone ? t('production.orderForm.version.none') : undefined}
        error={problem}
        onChange={onChange}
      />
      {kind === 'failed' ? (
        <InlineAlert tone="error" title={t('production.orderForm.error.versions')} />
      ) : null}
    </div>
  );
}
