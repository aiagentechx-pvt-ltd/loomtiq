import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  Put,
  Req,
  UseFilters,
} from '@nestjs/common';
import { permissionKey, RequirePermission } from '@loomtiq/auth';
import {
  clearStandardLimitsSchema,
  limitedStandardListSchema,
  setStandardLimitsSchema,
  standardLimitsSchema,
  tenantLimitsSchema,
  type TenantLimits,
} from '@loomtiq/contracts';
import { standardLimitEdit, standardLimitView } from '@loomtiq/quality';
import {
  clearSetting,
  readEffective,
  setSetting,
  type SettingRecord,
  type SettingWrite,
} from '@loomtiq/settings';
import { WriteError, WriteErrorCode, writeErrorMessage } from '@loomtiq/write';
import { parseInput } from './parse-input';
import { readerOf, writerOf, type SettingsHost, type SettingsRequest } from './signed-in';
import {
  LIMITS_ATTRIBUTE,
  STANDARD_LIMITS_GROUP,
  type StandardWithLimits,
} from './standard-limits';
import { SETTINGS_HOST, STANDARDS_WITH_LIMITS } from './tokens';
import { WriteErrorFilter } from './write-error.filter';

const VIEW = permissionKey(standardLimitView);
const EDIT = permissionKey(standardLimitEdit);

/**
 * The limits a tenant sets for the standards of its pack. They are one setting for the whole
 * tenant, so only a user assigned to all of it reads or writes them here.
 */
@UseFilters(new WriteErrorFilter())
@Controller('quality/standard-limits')
export class StandardLimitsController {
  constructor(
    @Inject(SETTINGS_HOST) private readonly host: SettingsHost,
    @Inject(STANDARDS_WITH_LIMITS) private readonly standards: readonly StandardWithLimits[],
  ) {}

  @Get()
  @RequirePermission(VIEW)
  list() {
    return { ['data']: limitedStandardListSchema.parse(this.standards.map(packLimitsOf)) };
  }

  @Get(':standardCode')
  @RequirePermission(VIEW)
  async read(@Req() request: SettingsRequest, @Param('standardCode') standardCode: string) {
    const chosen = this.requireStandard(standardCode);
    const effective = await readEffective(readerOf(this.host, request), this.host.settings, {
      group: STANDARD_LIMITS_GROUP,
      unitId: null,
      subject: standardCode,
    });
    const limits = effective.attributes.find(({ key }) => key === LIMITS_ATTRIBUTE);
    if (!limits) {
      throw new Error(`Setting group ${STANDARD_LIMITS_GROUP} has no ${LIMITS_ATTRIBUTE}.`);
    }
    return {
      ['data']: standardLimitsSchema.parse({
        ...packLimitsOf(chosen),
        asOf: effective.asOf,
        current: limits.own && tenantLimitsOf(limits.own),
        planned: limits.planned && tenantLimitsOf(limits.planned),
      }),
    };
  }

  @Put(':standardCode')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(EDIT)
  async set(
    @Req() request: SettingsRequest,
    @Param('standardCode') standardCode: string,
    @Body() body: unknown,
  ) {
    this.requireStandard(standardCode);
    const { limits, ...change } = parseInput(setStandardLimitsSchema, body);
    const caller = await writerOf(this.host, request);
    const record = await setSetting(caller, this.writeFor(caller.auth.tenantId), {
      ...change,
      subject: standardCode,
      value: limits,
    });
    return { ['data']: tenantLimitsOf(record) };
  }

  @Post(':standardCode/clear')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(EDIT)
  async clear(
    @Req() request: SettingsRequest,
    @Param('standardCode') standardCode: string,
    @Body() body: unknown,
  ) {
    this.requireStandard(standardCode);
    const change = parseInput(clearStandardLimitsSchema, body);
    const caller = await writerOf(this.host, request);
    const record = await clearSetting(caller, this.writeFor(caller.auth.tenantId), {
      ...change,
      subject: standardCode,
    });
    return { ['data']: tenantLimitsOf(record) };
  }

  private requireStandard(standardCode: string): StandardWithLimits {
    const chosen = this.standards.find(({ standard }) => standard.code === standardCode);
    if (!chosen) {
      throw new WriteError(WriteErrorCode.notFound, writeErrorMessage(WriteErrorCode.notFound));
    }
    return chosen;
  }

  private writeFor(tenantId: string): SettingWrite {
    return {
      deps: this.host.settings,
      permissionKey: EDIT,
      target: {
        group: STANDARD_LIMITS_GROUP,
        attribute: LIMITS_ATTRIBUTE,
        unitId: null,
        tenantId,
      },
    };
  }
}

function packLimitsOf({ standard, parameters, settableLimits }: StandardWithLimits) {
  return {
    standardCode: standard.code,
    label: standard.label,
    packLimits: settableLimits.read(parameters),
  };
}

function tenantLimitsOf({ value, validFrom, validTo, version }: SettingRecord): TenantLimits {
  return tenantLimitsSchema.parse({ limits: value, validFrom, validTo, version });
}
