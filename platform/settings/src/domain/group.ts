/** The root of every chain. The product's levels (company down to branch) come from its hierarchy port. */
export const TENANT_LEVEL = 'tenant';

export type AttributeType =
  | { readonly kind: 'boolean'; readonly default: boolean }
  | {
      readonly kind: 'integer';
      readonly default: number;
      readonly min?: number;
      readonly max?: number;
    }
  /** A decimal string such as "12.50". Never a JavaScript number. */
  | { readonly kind: 'decimal'; readonly default: string }
  | { readonly kind: 'text'; readonly default: string; readonly maxLength?: number }
  | { readonly kind: 'enum'; readonly default: string; readonly options: readonly string[] };

export type AttributeDefinition = AttributeType & {
  /** Translation key for the label. Nothing user-facing is stored here. */
  readonly labelKey: string;
  /** Levels the value may be set at, from `tenant` down. */
  readonly levels: readonly string[];
};

export interface GroupDefinition {
  readonly key: string;
  readonly labelKey: string;
  /** What a value belongs to, such as `warehouse_type`. Absent when the group has one set of values. */
  readonly subject?: { readonly kind: string; readonly labelKey: string };
  readonly attributes: Readonly<Record<string, AttributeDefinition>>;
}

const DECIMAL = /^-?\d{1,18}(\.\d{1,6})?$/;

/** Declare a group. Throws at start-up when a default breaks its own type or level list. */
export function defineGroup(definition: GroupDefinition): GroupDefinition {
  for (const [name, attribute] of Object.entries(definition.attributes)) {
    if (attribute.levels.length === 0) {
      throw new Error(`Attribute ${definition.key}.${name} allows no level.`);
    }
    if (checkValue(attribute, attribute.default) !== null) {
      throw new Error(`Attribute ${definition.key}.${name} has a default of the wrong type.`);
    }
  }
  return definition;
}

/** `null` when the value fits the attribute, otherwise a message key for the screen. */
export function checkValue(attribute: AttributeType, value: unknown): string | null {
  switch (attribute.kind) {
    case 'boolean':
      return typeof value === 'boolean' ? null : 'settings.value.boolean';
    case 'integer':
      if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
        return 'settings.value.integer';
      }
      return (attribute.min !== undefined && value < attribute.min) ||
        (attribute.max !== undefined && value > attribute.max)
        ? 'settings.value.range'
        : null;
    case 'decimal':
      return typeof value === 'string' && DECIMAL.test(value) ? null : 'settings.value.decimal';
    case 'text':
      if (typeof value !== 'string') {
        return 'settings.value.text';
      }
      return attribute.maxLength !== undefined && value.length > attribute.maxLength
        ? 'settings.value.length'
        : null;
    case 'enum':
      return typeof value === 'string' && attribute.options.includes(value)
        ? null
        : 'settings.value.option';
  }
}

export class GroupRegistry {
  private readonly groups = new Map<string, GroupDefinition>();

  constructor(groups: readonly GroupDefinition[] = []) {
    for (const group of groups) {
      this.register(group);
    }
  }

  register(group: GroupDefinition): void {
    if (this.groups.has(group.key)) {
      throw new Error(`Setting group ${group.key} is declared twice.`);
    }
    this.groups.set(group.key, group);
  }

  find(key: string): GroupDefinition | undefined {
    return this.groups.get(key);
  }

  list(): readonly GroupDefinition[] {
    return [...this.groups.values()];
  }
}
