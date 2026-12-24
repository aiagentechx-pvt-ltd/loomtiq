import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  Req,
  UseFilters,
} from '@nestjs/common';
import { permissionKey, RequirePermission } from '@loomtiq/auth';
import {
  ignoreDeliveryCommand,
  markPostedManuallyCommand,
  retryDeliveriesCommand,
} from '../application/delivery-actions';
import { deliverySave } from '../domain/permissions';
import type { IntegrationDeps } from './deps';
import { assertSameIds, type IntegrationRequest } from './request';
import { runCommand } from './run-command';
import { INTEGRATION_DEPS } from './tokens';
import { WriteErrorFilter } from './write-error.filter';

/** The deliveries that need a person: retry, ignore, or mark as posted by hand. */
@UseFilters(new WriteErrorFilter())
@Controller('integration/deliveries')
export class DeliveryController {
  constructor(@Inject(INTEGRATION_DEPS) private readonly deps: IntegrationDeps) {}

  @Post('retry')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(deliverySave))
  async retry(@Req() request: IntegrationRequest, @Body() body: unknown) {
    return runCommand({ deps: this.deps, request }, retryDeliveriesCommand(), body);
  }

  @Post(':deliveryId/ignore')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(deliverySave))
  async ignore(
    @Req() request: IntegrationRequest,
    @Param('deliveryId') deliveryId: string,
    @Body() body: unknown,
  ) {
    assertSameIds(body, { deliveryId });
    return runCommand({ deps: this.deps, request }, ignoreDeliveryCommand(), body);
  }

  @Post(':deliveryId/posted-manually')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(deliverySave))
  async markPosted(
    @Req() request: IntegrationRequest,
    @Param('deliveryId') deliveryId: string,
    @Body() body: unknown,
  ) {
    assertSameIds(body, { deliveryId });
    return runCommand({ deps: this.deps, request }, markPostedManuallyCommand(), body);
  }
}
