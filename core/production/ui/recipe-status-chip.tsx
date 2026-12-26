import type { RecipeVersion } from '@loomtiq/contracts';
import { StatusChip, type ChipTone } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

type RecipeVersionStatus = RecipeVersion['status'];

const tones: Record<RecipeVersionStatus, ChipTone> = {
  draft: 'info',
  published: 'success',
  retired: 'neutral',
};

/** The status of a recipe version as a word; the colour only repeats it. */
export function RecipeStatusChip({ status }: { status: RecipeVersionStatus }) {
  const t = useMessages();
  return (
    <StatusChip tone={tones[status]} dot>
      {t(`production.recipe.status.${status}`)}
    </StatusChip>
  );
}
