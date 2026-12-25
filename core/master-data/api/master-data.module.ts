import { Module, type DynamicModule } from '@nestjs/common';
import type { ItemAdminDeps } from '../application/deps';
import { ItemController } from './item.controller';
import { ItemDefinitionsController } from './item-definitions.controller';
import { ItemImportController } from './item-import.controller';
import { MasterDataController } from './master-data.controller';
import { ITEM_ADMIN_DEPS } from './tokens';

/** Imported bare, it answers only the status route. `register` adds the item routes. */
@Module({
  controllers: [MasterDataController],
})
export class MasterDataModule {
  static register(deps: ItemAdminDeps): DynamicModule {
    return {
      module: MasterDataModule,
      controllers: [ItemController, ItemDefinitionsController, ItemImportController],
      providers: [{ provide: ITEM_ADMIN_DEPS, useValue: deps }],
    };
  }
}
