import { Controller, Get } from '@nestjs/common';
import { permissionKey, RequirePermission } from '@loomtiq/auth';
import { moduleName, postgresSchema } from '../domain/name';
import { organisationView } from '../domain/permissions';

@Controller('master-data')
export class MasterDataController {
  @Get()
  @RequirePermission(permissionKey(organisationView))
  status(): { module: string; schema: string } {
    return { module: moduleName, schema: postgresSchema };
  }
}
