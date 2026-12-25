import 'reflect-metadata';
import { MODULE_METADATA } from '@nestjs/common/constants';
import { MasterDataController } from '../api/master-data.controller';
import { MasterDataModule } from '../api/master-data.module';

describe('routes of the module', () => {
  it('#1462 TC7 answers only the status route when the host imports it bare', () => {
    expect(Reflect.getMetadata(MODULE_METADATA.CONTROLLERS, MasterDataModule)).toEqual([
      MasterDataController,
    ]);
  });
});
