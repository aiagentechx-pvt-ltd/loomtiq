import type { ReactNode } from 'react';
import type { Recipe, RecipeVersion } from '@loomtiq/contracts';
import {
  FactList,
  MainAside,
  quantityText,
  SectionCard,
  Stack,
  unitSymbol,
} from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import { newestVersionOf } from './newest-version';
import { RecipeStatusChip } from './recipe-status-chip';
import { RecipeVersionLines, RecipeVersionOutputs } from './recipe-version-tables';

function BasisNote({ version }: { version: RecipeVersion }) {
  const t = useMessages();
  return (
    <p className="lq-record-section-note">
      {version.basis === 'by_quantity'
        ? t('production.recipe.baseBatch', { quantity: quantityText(version.baseBatch) })
        : t('production.recipe.batchUnit', { unit: unitSymbol(version.batchUnit) })}
    </p>
  );
}

function VersionFacts({ version }: { version: RecipeVersion }) {
  const t = useMessages();
  const clock = useBranchClock();
  return (
    <SectionCard
      title={t('production.recipe.version', { number: version.versionNumber })}
      headerEnd={<RecipeStatusChip status={version.status} />}
    >
      <FactList
        entries={[
          {
            key: 'basis',
            label: t('production.recipe.basis'),
            value: t(`production.recipe.basis.${version.basis}`),
          },
        ]}
      />
      <BasisNote version={version} />
      <p className="lq-record-section-note">
        {t('production.recipe.writtenBy', {
          name: version.createdBy.name,
          at: clock.formatDateTime(version.createdAt),
        })}
      </p>
    </SectionCard>
  );
}

interface VersionListProps {
  versions: readonly RecipeVersion[];
  shownId: string;
  onShow: (recipeVersionId: string) => void;
}

/** Every version, newest first; choosing one shows it beside the list. */
function VersionList({ versions, shownId, onShow }: VersionListProps) {
  const t = useMessages();
  return (
    <SectionCard title={t('production.recipe.versions')}>
      <table className="lq-plan-table" aria-label={t('production.recipe.versions')}>
        <tbody>
          {versions.map(({ recipeVersionId, versionNumber, status }) => (
            <tr
              key={recipeVersionId}
              aria-selected={recipeVersionId === shownId ? true : undefined}
            >
              <th scope="row">
                <button
                  type="button"
                  className="lq-code-link"
                  aria-current={recipeVersionId === shownId ? 'true' : undefined}
                  onClick={() => {
                    onShow(recipeVersionId);
                  }}
                >
                  {t('production.recipe.version', { number: versionNumber })}
                </button>
              </th>
              <td>
                <RecipeStatusChip status={status} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </SectionCard>
  );
}

export interface RecipeDetailCardProps {
  recipe: Recipe;
  /** Null for the newest version. */
  chosenId: string | null;
  onChoose: (recipeVersionId: string) => void;
  /** The buttons for the version on show. */
  actionsOf: (version: RecipeVersion) => ReactNode;
}

/** The versions of a recipe, and the materials and outputs of the chosen one: the newest at first. */
export function RecipeDetailCard({ recipe, chosenId, onChoose, actionsOf }: RecipeDetailCardProps) {
  const { versions } = recipe;
  const shown =
    versions.find(({ recipeVersionId }) => recipeVersionId === chosenId) ?? newestVersionOf(recipe);
  return (
    <MainAside
      main={
        <Stack>
          {actionsOf(shown)}
          <VersionFacts version={shown} />
          <RecipeVersionLines version={shown} />
          <RecipeVersionOutputs version={shown} />
        </Stack>
      }
      aside={<VersionList versions={versions} shownId={shown.recipeVersionId} onShow={onChoose} />}
    />
  );
}
