import { permissionKey } from '@loomtiq/auth';
import {
  recipeErrors,
  saveRecipeVersionCommandSchema,
  saveRecipeVersionResultSchema,
  type SaveRecipeVersionCommand,
  type SaveRecipeVersionResult,
} from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import type { AuditedRow, CommandDefinition, CommandSession } from '@loomtiq/write';
import { recipeSave } from '../domain/permissions';
import {
  insertDraft,
  insertRecipe,
  lockRecipe,
  lockVersion,
  nextVersionNumber,
  overwriteDraft,
  type RecipeRow,
  type RecipeVersionRow,
  type VersionContent,
} from '../infra/recipe-repository';
import { auditedInsertOrDelete, auditedUpdate } from './audited-row';
import { changedSinceRefusal } from './change-version-status';
import { itemText, requireUsableItems } from './item-lookup';
import type { ProductionPorts } from './ports';
import { auditedParts, batchValues, NO_BRANCH } from './recipe-audit';
import { assertFitsBasis, contentOf, storedRef } from './recipe-content';
import { ProductionRefusal } from './refusal';

type SaveSession = CommandSession<SaveRecipeVersionCommand>;
type SavedVersion = Pick<RecipeVersionRow, 'id' | 'versionNumber' | 'version'>;
type Written = { saved: SavedVersion; auditedRows: AuditedRow[] };
/** The recipe a version is saved to, and its audit row when this command made it. */
type OwnRecipe = Pick<RecipeRow, 'id' | 'outputItemId' | 'outputVariantId'> & {
  auditedRows: AuditedRow[];
};

const VERSION = 'recipe_version';

/** The recipe named, held until commit, or a new one for its item and variant. */
async function takeRecipe({ tx, input, stamp }: SaveSession): Promise<OwnRecipe> {
  if (input.recipe.kind === 'existing') {
    const { recipeId } = input.recipe;
    const found = await lockRecipe(tx, recipeId);
    if (found === null) {
      throw new ProductionRefusal(recipeErrors.recipeNotFound, 'recipe.recipeId', recipeId);
    }
    return { ...found, auditedRows: [] };
  }
  const { itemId: outputItemId, variantId: outputVariantId } = storedRef({
    itemId: input.recipe.outputItemId,
    variantId: input.recipe.outputVariantId,
  });
  const id = uuidv7();
  if ((await insertRecipe(tx, { id, outputItemId, outputVariantId, stamp })) === 'recipe_exists') {
    const named = itemText({ itemId: outputItemId, variantId: outputVariantId });
    throw new ProductionRefusal(recipeErrors.recipeExists, 'recipe.outputItemId', named);
  }
  const created = auditedInsertOrDelete(
    { ...NO_BRANCH, entity: 'recipe', entityId: id, action: 'insert' },
    { output_item_id: outputItemId, output_variant_id: outputVariantId },
  );
  return { id, outputItemId, outputVariantId, auditedRows: [created] };
}

/**
 * The caller's own draft to write over, held until commit. Null starts a new version: when no draft
 * is named, and when the one named is somebody else's, which stays as it is.
 */
async function takeOwnDraft(
  { tx, input, actor }: SaveSession,
  recipeId: string,
): Promise<RecipeVersionRow | null> {
  if (input.recipe.kind === 'new' || input.recipe.draft === null) {
    return null;
  }
  const { recipeVersionId, expectedVersion } = input.recipe.draft;
  const field = 'recipe.draft.recipeVersionId';
  const draft = await lockVersion(tx, recipeVersionId);
  if (draft?.recipeId !== recipeId) {
    throw new ProductionRefusal(recipeErrors.versionNotFound, field, recipeVersionId);
  }
  if (draft.status !== 'draft') {
    throw new ProductionRefusal(recipeErrors.versionNotDraft, field, draft.status);
  }
  if (draft.createdBy !== actor.id) {
    return null;
  }
  if (draft.version !== expectedVersion) {
    throw changedSinceRefusal(draft);
  }
  return draft;
}

async function startVersion(
  { tx, actor, stamp }: SaveSession,
  recipeId: string,
  content: VersionContent,
): Promise<Written> {
  const id = uuidv7();
  const versionNumber = await nextVersionNumber(tx, recipeId);
  const createdByName = actor.label;
  const parts = await insertDraft(tx, {
    id,
    recipeId,
    versionNumber,
    createdByName,
    content,
    stamp,
  });
  const created = auditedInsertOrDelete(
    { ...NO_BRANCH, entity: VERSION, entityId: id, action: 'insert' },
    {
      recipe_id: recipeId,
      version_number: versionNumber,
      status: 'draft',
      ...batchValues(content),
    },
  );
  return {
    saved: { id, versionNumber, version: 1 },
    auditedRows: [created, ...auditedParts(parts, 'insert')],
  };
}

async function writeOver(
  { tx, stamp }: SaveSession,
  draft: RecipeVersionRow,
  content: VersionContent,
): Promise<Written> {
  const { id, versionNumber, version } = draft;
  const replaced = await overwriteDraft(tx, { id, readVersion: version, content, stamp });
  // `takeOwnDraft` holds the lock, so this is only for a caller that skipped it.
  if (replaced === 'refused') {
    throw changedSinceRefusal(draft);
  }
  return {
    saved: { id, versionNumber, version: version + 1 },
    auditedRows: [
      auditedUpdate(
        { ...NO_BRANCH, entity: VERSION, entityId: id },
        batchValues(draft),
        batchValues(content),
      ),
      ...auditedParts(replaced.dropped, 'delete'),
      ...auditedParts(replaced.written, 'insert'),
    ],
  };
}

function assertMakesItemOf(recipe: OwnRecipe, content: VersionContent): void {
  const main = content.outputs.find(({ role }) => role === 'main');
  if (main === undefined) {
    throw new Error('The contract lets no recipe version through without a main output.');
  }
  if (main.itemId !== recipe.outputItemId || main.variantId !== recipe.outputVariantId) {
    throw new ProductionRefusal(
      recipeErrors.mainOutputNotRecipeItem,
      `outputs.${main.outputNumber - 1}.itemId`,
      itemText(main),
    );
  }
}

/** Saves a draft: a new version of a recipe, or the caller's own draft written over (ADR-0039 D2). */
export function saveRecipeVersionCommand(
  ports: Pick<ProductionPorts, 'lookupItems' | 'lookupVariants'>,
): CommandDefinition<SaveRecipeVersionCommand, SaveRecipeVersionResult> {
  return {
    module: 'production',
    name: 'save_recipe_version',
    permission: { kind: 'catalogue', key: permissionKey(recipeSave) },
    schema: saveRecipeVersionCommandSchema,
    commandId: (input) => input.commandId,
    resultSchema: saveRecipeVersionResultSchema,
    handle: async (session) => {
      const { tx, input } = session;
      const content = contentOf(input);
      const refs = [
        ...content.outputs.map((output, index) => ({
          ...output,
          field: `outputs.${index}.itemId`,
        })),
        ...content.lines.map((line, index) => ({ ...line, field: `lines.${index}.itemId` })),
      ];
      const refusal = recipeErrors.itemInactive;
      const items = await requireUsableItems(tx, ports, { refs, refusal });
      assertFitsBasis(content, items);
      const recipe = await takeRecipe(session);
      assertMakesItemOf(recipe, content);
      const draft = await takeOwnDraft(session, recipe.id);
      const { saved, auditedRows } =
        draft === null
          ? await startVersion(session, recipe.id, content)
          : await writeOver(session, draft, content);
      return {
        result: {
          commandId: input.commandId,
          recipeId: recipe.id,
          recipeVersionId: saved.id,
          versionNumber: saved.versionNumber,
          version: saved.version,
        },
        auditedRows: [...recipe.auditedRows, ...auditedRows],
      };
    },
  };
}
