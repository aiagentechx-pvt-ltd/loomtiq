import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Req,
  UseFilters,
} from '@nestjs/common';
import { permissionKey, RequirePermission } from '@loomtiq/auth';
import { executeCommand } from '@loomtiq/write';
import { publishRecipeVersionCommand } from '../application/publish-recipe-version';
import { retireRecipeVersionCommand } from '../application/retire-recipe-version';
import { saveRecipeVersionCommand } from '../application/save-recipe-version';
import { recipeApprove, recipeSave } from '../domain/permissions';
import { writeCallerOf, type ProductionDeps } from './deps';
import type { ProductionRequest } from './request';
import { PRODUCTION_DEPS } from './tokens';
import { WriteErrorFilter } from './write-error.filter';

/** Recipe routes. Recipes belong to the tenant, so no active branch is needed. */
@UseFilters(new WriteErrorFilter())
@Controller('production')
export class RecipeController {
  constructor(@Inject(PRODUCTION_DEPS) private readonly deps: ProductionDeps) {}

  /** Saves a new version, or the caller's own draft again. */
  @Post('recipe-versions')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(recipeSave))
  async saveVersion(@Req() request: ProductionRequest, @Body() body: unknown) {
    const command = saveRecipeVersionCommand(this.deps.ports);
    return executeCommand(await writeCallerOf(this.deps, request), command, body);
  }

  /** Opens a draft that somebody else wrote to orders. */
  @Post('recipe-versions/publish')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(recipeApprove))
  async publishVersion(@Req() request: ProductionRequest, @Body() body: unknown) {
    const caller = await writeCallerOf(this.deps, request);
    return executeCommand(caller, publishRecipeVersionCommand, body);
  }

  /** Closes a published version to new orders. */
  @Post('recipe-versions/retire')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(recipeApprove))
  async retireVersion(@Req() request: ProductionRequest, @Body() body: unknown) {
    const caller = await writeCallerOf(this.deps, request);
    return executeCommand(caller, retireRecipeVersionCommand, body);
  }
}
