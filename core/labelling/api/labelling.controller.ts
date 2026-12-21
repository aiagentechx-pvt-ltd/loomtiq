import { Controller, Get } from '@nestjs/common';
import { moduleName, postgresSchema } from '../domain/name';

@Controller('labelling')
export class LabellingController {
  @Get()
  status(): { module: string; schema: string } {
    return { module: moduleName, schema: postgresSchema };
  }
}
