import { Controller, Get } from '@nestjs/common';
import { moduleName, postgresSchema } from '../domain/name';

@Controller('shipping')
export class ShippingController {
  @Get()
  status(): { module: string; schema: string } {
    return { module: moduleName, schema: postgresSchema };
  }
}
