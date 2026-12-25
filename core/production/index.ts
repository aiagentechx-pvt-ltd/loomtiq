export { ProductionModule, type ProductionModuleOptions } from './api';
export type { ItemRecord, ItemVariantRecord, ProductionPorts } from './application/ports';
export { saveRecipeVersionCommand } from './application/save-recipe-version';
export { moduleName, permissions, postgresSchema } from './domain';
export { production } from './infra';
