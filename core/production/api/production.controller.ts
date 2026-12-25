import { Controller, Get } from '@nestjs/common';
import { moduleName, postgresSchema } from '../domain/name';

@Controller('production')
export class ProductionController {
  @Get()
  status(): { module: string; schema: string } {
    return { module: moduleName, schema: postgresSchema };
  }
}
