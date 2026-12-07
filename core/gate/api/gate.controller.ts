import { Controller, Get } from '@nestjs/common';
import { moduleName, postgresSchema } from '../domain/name';

@Controller('gate')
export class GateController {
  @Get()
  status(): { module: string; schema: string } {
    return { module: moduleName, schema: postgresSchema };
  }
}
