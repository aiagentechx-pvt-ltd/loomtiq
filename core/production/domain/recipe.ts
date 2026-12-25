/** By quantity a version has a base batch and fixed lines; by percentage each line is a part of any batch. */
export const recipeBases = ['by_quantity', 'by_percentage'] as const;

/** draft: its author may still change it. published: orders may use it, and it never changes. retired: no new order may use it. */
export const recipeVersionStatuses = ['draft', 'published', 'retired'] as const;

export const recipeOutputRoles = ['main', 'co_product', 'by_product'] as const;

/** Whether a figure in the line's unit is multiplied or divided by the lot's attribute to give base units. */
export const linkRules = ['multiply', 'divide'] as const;

/** The stage is an instruction in a few words, not a routing step. */
export const MAX_STAGE_LENGTH = 80;
