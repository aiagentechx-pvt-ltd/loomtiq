import { eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { auditEntryProbe, type SeededUser } from '@loomtiq/testing';
import { productionOrder } from '../../infra/order-schema';
import { recipeVersion } from '../../infra/schema';
import {
  author,
  colleague,
  recipes,
  refusalOf,
  requestBy,
  saveBody,
} from './recipe-command-fixture';
import { asPlanner, insertOrder } from './order-fixture';
import { database, home, otherTenant } from './recipe-fixture';

interface ReadVersion {
  recipeVersionId: string;
  version: number;
}

const draftByAuthor = async () =>
  (await recipes().saveVersion(requestBy(author()), saveBody())).data;

const stepOn = ({ recipeVersionId, version }: ReadVersion) => ({
  commandId: uuidv7(),
  recipeVersionId,
  expectedVersion: version,
});

const publish = (body: object, user: SeededUser = colleague()) =>
  recipes().publishVersion(requestBy(user), body);

const retire = (body: object, user: SeededUser = colleague()) =>
  recipes().retireVersion(requestBy(user), body);

const published = async () => (await publish(stepOn(await draftByAuthor()))).data;

const statusOf = async ({ recipeVersionId }: ReadVersion) => {
  const [found] = await asPlanner((tx) =>
    tx.select().from(recipeVersion).where(eq(recipeVersion.id, recipeVersionId)),
  );
  return found?.status;
};

describe('publishing and retiring a recipe version', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('#1496 TC1 publishes a draft that somebody else wrote', async () => {
    const draft = await draftByAuthor();
    const publishing = await publish(stepOn(draft));
    expect(publishing.data).toMatchObject({ status: 'published', version: draft.version + 1 });
    expect(await statusOf(draft)).toBe('published');
    const audits = await asPlanner((tx) =>
      tx.select().from(auditEntryProbe).where(eq(auditEntryProbe.action, 'update')),
    );
    expect(audits).toContainEqual(
      expect.objectContaining({
        entityId: draft.recipeVersionId,
        fieldName: 'status',
        beforeValue: 'draft',
        afterValue: 'published',
      }),
    );
  });

  it('#1496 TC2 refuses the person who wrote it, even with the right to publish', async () => {
    const draft = await draftByAuthor();
    expect(await refusalOf(publish(stepOn(draft), author()))).toMatchObject({
      code: 'recipe_publisher_is_author',
    });
    expect(await statusOf(draft)).toBe('draft');
  });

  it('#1496 TC3 does not publish a published version again', async () => {
    const version = await published();
    expect(await refusalOf(publish(stepOn(version)))).toMatchObject({
      code: 'recipe_version_not_draft',
    });
  });

  it('#1496 TC3 does not let a published version be saved over', async () => {
    const version = await published();
    const [stored] = await asPlanner((tx) => tx.select().from(recipeVersion));
    const over = saveBody({
      recipe: {
        kind: 'existing',
        recipeId: stored?.recipeId,
        draft: { recipeVersionId: version.recipeVersionId, expectedVersion: version.version },
      },
    });
    const saving = recipes().saveVersion(requestBy(author()), over);
    expect(await refusalOf(saving)).toMatchObject({ code: 'recipe_version_not_draft' });
  });

  it('#1496 TC4 retires a published version and leaves the orders made from it', async () => {
    const version = await published();
    const { recipeVersionId } = version;
    await asPlanner((tx) => insertOrder(tx, home(), { recipeVersionId }));
    const readOrders = () => asPlanner((tx) => tx.select().from(productionOrder));
    const before = await readOrders();
    expect((await retire(stepOn(version))).data).toMatchObject({ status: 'retired' });
    expect(before).toHaveLength(1);
    expect(await readOrders()).toEqual(before);
  });

  it('#1496 retires only a published version, and only once', async () => {
    const draft = await draftByAuthor();
    const notPublished = { code: 'recipe_version_not_published' };
    expect(await refusalOf(retire(stepOn(draft)))).toMatchObject(notPublished);
    const { data: version } = await publish(stepOn(draft));
    const { data: retired } = await retire(stepOn(version));
    expect(await refusalOf(retire(stepOn(retired)))).toMatchObject(notPublished);
  });

  it('#1496 TC6 gives a repeated command its first result', async () => {
    const publishing = stepOn(await draftByAuthor());
    const first = await publish(publishing);
    expect(await publish(publishing)).toEqual(first);
    const retiring = stepOn(first.data);
    const retired = await retire(retiring);
    expect(await retire(retiring)).toEqual(retired);
  });

  it('#1496 refuses a draft that its author saved since it was read', async () => {
    const draft = await draftByAuthor();
    const { recipeId, recipeVersionId, version } = draft;
    const again = { recipeVersionId, expectedVersion: version };
    const recipe = { kind: 'existing', recipeId, draft: again };
    await recipes().saveVersion(requestBy(author()), saveBody({ recipe }));
    expect(await refusalOf(publish(stepOn(draft)))).toMatchObject({
      code: 'WRITE-003',
      conflict: { version: 2, changedBy: { displayName: author().email } },
    });
  });

  it('#1496 publishes once when two people do it at the same time', async () => {
    const draft = await draftByAuthor();
    const outcomes = await Promise.allSettled([publish(stepOn(draft)), publish(stepOn(draft))]);
    const refused = outcomes.filter((outcome) => outcome.status === 'rejected');
    expect(refused).toHaveLength(1);
    expect(await refusalOf(Promise.reject(refused[0]?.reason))).toMatchObject({
      code: 'recipe_version_not_draft',
    });
    expect(await statusOf(draft)).toBe('published');
  });

  it('#1496 does not find the version of another tenant', async () => {
    const draft = await draftByAuthor();
    const stranger = otherTenant().users.corporate;
    const notFound = { code: 'recipe_version_not_found' };
    expect(await refusalOf(publish(stepOn(draft), stranger))).toMatchObject(notFound);
    expect(await refusalOf(retire(stepOn(draft), stranger))).toMatchObject(notFound);
  });

  it('#1496 needs the right to approve recipes', async () => {
    const draft = await draftByAuthor();
    const writer = requestBy(colleague(), ['production.recipe.save']);
    const body = stepOn(draft);
    await expect(recipes().publishVersion(writer, body)).rejects.toThrow('recipe.approve');
    await expect(recipes().retireVersion(writer, body)).rejects.toThrow('recipe.approve');
  });
});
