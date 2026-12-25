import {
  attributeValueSchema,
  type AttributeInput,
  type AttributeValue,
  type CreateItemInput,
  type ItemDefinitions,
  type ItemDetail,
  type ItemListPage,
  type UpdateItemInput,
} from '@loomtiq/contracts';
import { WriteErrorCode, type WriteFailureBody } from '@loomtiq/write/envelope';
import type { ItemApi, ItemListRequest, ItemWriteResult } from './item-api';
import { attributeField } from './item-draft';
import { SAMPLE_USER } from './item-sample';

const FIRST_VERSION = 1;

/** Items kept in memory, for stories and screen tests. */
export class MemoryItemApi implements ItemApi {
  private items: readonly ItemDetail[];

  constructor(
    items: readonly ItemDetail[],
    private readonly itemDefinitions: ItemDefinitions,
  ) {
    this.items = items;
  }

  definitions(): Promise<ItemDefinitions> {
    return Promise.resolve(this.itemDefinitions);
  }

  list(request: ItemListRequest): Promise<ItemListPage> {
    const matched = this.items
      .filter((item) => matches(item, request))
      .map((item) => ({ ...item, missingAttributes: this.missingOf(item) }));
    const following = matched
      .filter((item) => item.active === (request.status === 'active'))
      .filter((item) => !request.incomplete || item.missingAttributes.length > 0)
      .sort((left, right) => compareCodes(left.code, right.code))
      .filter(
        ({ code }) => request.afterCode === null || compareCodes(code, request.afterCode) > 0,
      );
    const rows = following.slice(0, request.pageSize);
    const active = matched.filter((item) => item.active).length;
    return Promise.resolve({
      rows,
      nextAfterCode: following.length > rows.length ? (rows.at(-1)?.code ?? null) : null,
      counts: { active, inactive: matched.length - active },
    });
  }

  get(itemId: string): Promise<ItemDetail | null> {
    return Promise.resolve(this.items.find(({ id }) => id === itemId) ?? null);
  }

  create({
    itemClass = null,
    attributes = [],
    ...input
  }: CreateItemInput): Promise<ItemWriteResult> {
    const now = new Date().toISOString();
    return this.save({
      ...input,
      id: crypto.randomUUID(),
      itemClass,
      active: true,
      version: FIRST_VERSION,
      createdAt: now,
      createdBy: SAMPLE_USER,
      updatedAt: now,
      updatedBy: SAMPLE_USER,
      attributes: this.withSent([], attributes),
    });
  }

  async update(
    itemId: string,
    { attributes = [], ...input }: UpdateItemInput,
  ): Promise<ItemWriteResult> {
    const stored = await this.get(itemId);
    if (!stored) {
      throw new Error(`There is no item ${itemId}.`);
    }
    if (stored.version !== input.version) {
      return { ok: false, failure: lateSave(stored) };
    }
    const { itemClass = stored.itemClass } = input;
    const changed = {
      ...stored,
      ...input,
      itemClass,
      version: stored.version + 1,
      attributes: this.withSent(stored.attributes, attributes),
    };
    // As on the server: an incomplete item can still be renamed or deactivated.
    return itemClass === stored.itemClass && attributes.length === 0
      ? this.store(changed)
      : this.save(changed);
  }

  private save(item: ItemDetail): Promise<ItemWriteResult> {
    const missing = this.missingOf(item);
    if (missing.length > 0) {
      return Promise.resolve({ ok: false, failure: incomplete(item, missing) });
    }
    return this.store(item);
  }

  private store(item: ItemDetail): Promise<ItemWriteResult> {
    this.items = [...this.items.filter(({ id }) => id !== item.id), item];
    return Promise.resolve({ ok: true, item });
  }

  private missingOf({ itemClass, attributes }: ItemDetail): string[] {
    const required =
      this.itemDefinitions.classes.find(({ code }) => code === itemClass)?.required ?? [];
    return required.filter((code) => !attributes.some((attribute) => attribute.code === code));
  }

  private withSent(
    stored: readonly AttributeValue[],
    sent: readonly AttributeInput[],
  ): AttributeValue[] {
    const kept = stored.filter(({ code }) => !sent.some((input) => input.code === code));
    return [...kept, ...sent.flatMap((input) => this.storedValue(input))];
  }

  private storedValue({ code, value, unit }: AttributeInput): AttributeValue[] {
    const definition = this.itemDefinitions.attributes.find((attribute) => attribute.code === code);
    return definition && value !== null
      ? [
          attributeValueSchema.parse({
            code,
            from: 'item',
            valueType: definition.valueType,
            value,
            unit,
          }),
        ]
      : [];
  }
}

function lateSave(stored: ItemDetail): WriteFailureBody {
  return {
    code: WriteErrorCode.conflict,
    message: 'Someone else saved this item first.',
    conflict: {
      version: stored.version,
      changedBy: { type: 'user', displayName: 'Sample user' },
      changedAt: stored.updatedAt,
      server: stored,
    },
  };
}

function incomplete({ itemClass }: ItemDetail, missing: readonly string[]): WriteFailureBody {
  return {
    code: WriteErrorCode.invalid,
    message: 'The request is not valid.',
    fields: missing.map((code) => ({
      field: attributeField(code),
      message: `Class "${String(itemClass)}" requires attribute "${code}".`,
    })),
  };
}

function matches(item: ItemDetail, { search, itemClass }: ItemListRequest): boolean {
  const text = search.trim().toLowerCase();
  return (
    `${item.code} ${item.name}`.toLowerCase().includes(text) &&
    (itemClass === null || item.itemClass === itemClass)
  );
}

function compareCodes(left: string, right: string): number {
  return left.toLowerCase().localeCompare(right.toLowerCase());
}
