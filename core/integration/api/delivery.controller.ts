import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  Query,
  Req,
  UseFilters,
} from '@nestjs/common';
import { permissionKey, RequirePermission } from '@loomtiq/auth';
import {
  ignoreDeliveryCommand,
  markPostedManuallyCommand,
  retryDeliveriesCommand,
} from '../application/delivery-actions';
import { readDeliveries, readDelivery } from '../application/read-deliveries';
import { deliverySave, deliveryView } from '../domain/permissions';
import type { IntegrationDeps } from './deps';
import { assertSameIds, readerOf, type IntegrationRequest } from './request';
import { runCommand } from './run-command';
import { INTEGRATION_DEPS } from './tokens';
import { WriteErrorFilter } from './write-error.filter';

/** The deliveries: the error queue, one with its attempts, and what a person does about it. */
@UseFilters(new WriteErrorFilter())
@Controller('integration/deliveries')
export class DeliveryController {
  constructor(@Inject(INTEGRATION_DEPS) private readonly deps: IntegrationDeps) {}

  @Get()
  @RequirePermission(permissionKey(deliveryView))
  async list(@Req() request: IntegrationRequest, @Query() query: unknown) {
    return { ['data']: await readDeliveries(readerOf(this.deps, request), query) };
  }

  @Get(':deliveryId')
  @RequirePermission(permissionKey(deliveryView))
  async read(@Req() request: IntegrationRequest, @Param('deliveryId') deliveryId: string) {
    return { ['data']: await readDelivery(readerOf(this.deps, request), deliveryId) };
  }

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
