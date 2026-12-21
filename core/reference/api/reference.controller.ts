import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseFilters,
} from '@nestjs/common';
import { Authenticated, permissionKey, RequirePermission } from '@loomtiq/auth';
import {
  createGlobalValue,
  listGlobalLists,
  listGlobalValues,
  loadStandardLists,
  lookupGlobalValues,
  updateGlobalValue,
} from '../application/global-master';
import {
  createPlace,
  listPlaces,
  loadPlacePack,
  lookupPlaceLevels,
  lookupPlacePath,
  lookupPlaces,
  updatePlaceRecord,
} from '../application/places';
import {
  createConversion,
  createUnitOfMeasure,
  listConversions,
  listUnits,
  loadStandardUnits,
  lookupConversions,
  lookupUnits,
  updateConversionRecord,
  updateUnitOfMeasure,
} from '../application/units';
import type { ReferenceCaller, ReferenceWriteDeps } from '../application/common';
import {
  globalMasterEdit,
  globalMasterSave,
  globalMasterView,
  placeEdit,
  placeSave,
  placeView,
  unitOfMeasureEdit,
  unitOfMeasureSave,
  unitOfMeasureView,
} from '../domain/permissions';
import type { ReferenceDeps } from './deps';
import { signedIn, type ReferenceRequest } from './request';
import { REFERENCE_DEPS } from './tokens';
import { WriteErrorFilter } from './write-error.filter';

/**
 * Lookups need a signed-in user at any scope (forms in other modules read them) and return active
 * records only. Administration needs the key and a corporate assignment.
 */
@UseFilters(new WriteErrorFilter())
@Controller('master-data/reference')
export class ReferenceController {
  constructor(@Inject(REFERENCE_DEPS) private readonly deps: ReferenceDeps) {}

  // ---------------------------------------------------------------- lookups

  @Get('lookups/global/:list')
  @Authenticated()
  async lookupGlobal(
    @Req() request: ReferenceRequest,
    @Param('list') list: string,
    @Query() query: unknown,
  ) {
    return { data: await lookupGlobalValues(reader(request, this.deps), list, query) };
  }

  @Get('lookups/place-levels')
  @Authenticated()
  async lookupLevels(@Req() request: ReferenceRequest, @Query() query: unknown) {
    return { data: await lookupPlaceLevels(reader(request, this.deps), query) };
  }

  @Get('lookups/places')
  @Authenticated()
  async lookupPlaceCascade(@Req() request: ReferenceRequest, @Query() query: unknown) {
    return { data: await lookupPlaces(reader(request, this.deps), query) };
  }

  @Get('lookups/places/:id/path')
  @Authenticated()
  async lookupPath(@Req() request: ReferenceRequest, @Param('id') id: string) {
    return { data: await lookupPlacePath(reader(request, this.deps), id) };
  }

  @Get('lookups/units')
  @Authenticated()
  async lookupUnitList(@Req() request: ReferenceRequest, @Query() query: unknown) {
    return { data: await lookupUnits(reader(request, this.deps), query) };
  }

  @Get('lookups/unit-conversions')
  @Authenticated()
  async lookupConversionList(@Req() request: ReferenceRequest, @Query() query: unknown) {
    return { data: await lookupConversions(reader(request, this.deps), query) };
  }

  // ---------------------------------------------------------- global master

  @Get('global-lists')
  @RequirePermission(permissionKey(globalMasterView))
  async globalLists(@Req() request: ReferenceRequest) {
    return { data: await listGlobalLists(reader(request, this.deps)) };
  }

  @Get('global-lists/:list/values')
  @RequirePermission(permissionKey(globalMasterView))
  async globalValues(
    @Req() request: ReferenceRequest,
    @Param('list') list: string,
    @Query() query: unknown,
  ) {
    return { data: await listGlobalValues(reader(request, this.deps), list, query) };
  }

  @Post('global-lists/standard')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(globalMasterSave))
  loadLists(@Req() request: ReferenceRequest) {
    return loadStandardLists(writer(request, this.deps));
  }

  @Post('global-lists/:list/values')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(globalMasterSave))
  createValue(
    @Req() request: ReferenceRequest,
    @Param('list') list: string,
    @Body() body: unknown,
  ) {
    return createGlobalValue(writer(request, this.deps), list, body);
  }

  @Patch('global-lists/:list/values/:code')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(globalMasterEdit))
  updateValue(
    @Req() request: ReferenceRequest,
    @Param('list') list: string,
    @Param('code') code: string,
    @Body() body: unknown,
  ) {
    return updateGlobalValue(writer(request, this.deps), list, code, body);
  }

  // ----------------------------------------------------------------- places

  @Get('places')
  @RequirePermission(permissionKey(placeView))
  async places(@Req() request: ReferenceRequest, @Query() query: unknown) {
    return { data: await listPlaces(reader(request, this.deps), query) };
  }

  @Post('places/standard')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(placeSave))
  loadPack(@Req() request: ReferenceRequest, @Body() body: unknown) {
    return loadPlacePack(writer(request, this.deps), body);
  }

  @Post('places')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(placeSave))
  createPlaceRecord(@Req() request: ReferenceRequest, @Body() body: unknown) {
    return createPlace(writer(request, this.deps), body);
  }

  @Patch('places/:id')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(placeEdit))
  updatePlace(@Req() request: ReferenceRequest, @Param('id') id: string, @Body() body: unknown) {
    return updatePlaceRecord(writer(request, this.deps), id, body);
  }

  // ------------------------------------------------------------------ units

  @Get('units')
  @RequirePermission(permissionKey(unitOfMeasureView))
  async units(@Req() request: ReferenceRequest, @Query() query: unknown) {
    return { data: await listUnits(reader(request, this.deps), query) };
  }

  @Post('units/standard')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(unitOfMeasureSave))
  loadUnits(@Req() request: ReferenceRequest) {
    return loadStandardUnits(writer(request, this.deps));
  }

  @Post('units')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(unitOfMeasureSave))
  createUnit(@Req() request: ReferenceRequest, @Body() body: unknown) {
    return createUnitOfMeasure(writer(request, this.deps), body);
  }

  @Patch('units/:id')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(unitOfMeasureEdit))
  updateUnit(@Req() request: ReferenceRequest, @Param('id') id: string, @Body() body: unknown) {
    return updateUnitOfMeasure(writer(request, this.deps), id, body);
  }

  // ------------------------------------------------------------ conversions

  @Get('unit-conversions')
  @RequirePermission(permissionKey(unitOfMeasureView))
  async conversions(@Req() request: ReferenceRequest, @Query() query: unknown) {
    return { data: await listConversions(reader(request, this.deps), query) };
  }

  @Post('unit-conversions')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(unitOfMeasureSave))
  createConversionRecord(@Req() request: ReferenceRequest, @Body() body: unknown) {
    return createConversion(writer(request, this.deps), body);
  }

  @Patch('unit-conversions/:id')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(unitOfMeasureEdit))
  updateConversion(
    @Req() request: ReferenceRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return updateConversionRecord(writer(request, this.deps), id, body);
  }
}

function reader(request: ReferenceRequest, deps: ReferenceDeps): ReferenceCaller {
  return { db: deps.db, auth: signedIn(request).auth, resolver: deps.resolver };
}

function writer(request: ReferenceRequest, deps: ReferenceDeps): ReferenceWriteDeps {
  const principal = signedIn(request);
  return {
    db: deps.db,
    catalogue: deps.catalogue,
    resolver: deps.resolver,
    auth: principal.auth,
    granted: principal.permissions,
    actor: { type: 'user', id: principal.auth.userId, label: principal.loginId },
    ...(deps.whereUsed ? { whereUsed: deps.whereUsed } : {}),
  };
}
