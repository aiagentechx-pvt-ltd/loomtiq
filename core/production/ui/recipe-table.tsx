import type { RecipeRow } from '@loomtiq/contracts';
import { useMessages } from '@loomtiq/ui/shell';
import { itemText } from './item-text';
import { RecipeStatusChip } from './recipe-status-chip';

export interface RecipeTableProps {
  rows: readonly RecipeRow[];
  onOpen: (recipeId: string) => void;
}

function RecipeTableRow({ row, onOpen }: { row: RecipeRow; onOpen: (recipeId: string) => void }) {
  const t = useMessages();
  const { publishedVersion, newestVersion } = row;
  return (
    <tr>
      <td>
        <button
          type="button"
          className="lq-code-link"
          onClick={() => {
            onOpen(row.recipeId);
          }}
        >
          {itemText(row.outputItem, row.outputVariant)}
        </button>
      </td>
      <td>
        {publishedVersion === null
          ? t('production.recipes.nonePublished')
          : t('production.recipe.version', { number: publishedVersion.versionNumber })}
      </td>
      <td>
        {t('production.recipe.version', { number: newestVersion.versionNumber })}{' '}
        <RecipeStatusChip status={newestVersion.status} />
      </td>
    </tr>
  );
}

/** One row per recipe; its item opens it. */
export function RecipeTable({ rows, onOpen }: RecipeTableProps) {
  const t = useMessages();
  return (
    <table className="lq-plan-table" aria-label={t('production.recipes.title')}>
      <thead>
        <tr>
          <th scope="col">{t('production.recipes.column.item')}</th>
          <th scope="col">{t('production.recipes.column.published')}</th>
          <th scope="col">{t('production.recipes.column.status')}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <RecipeTableRow key={row.recipeId} row={row} onOpen={onOpen} />
        ))}
      </tbody>
    </table>
  );
}
