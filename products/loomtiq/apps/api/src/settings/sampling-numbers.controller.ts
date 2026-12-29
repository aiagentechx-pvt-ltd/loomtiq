import {
  Body,
  Controller,
  Get,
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
  clearSamplingNumbersSchema,
  setSamplingNumbersSchema,
  standardSamplingNumbersSchema,
  standardPackSamplingListSchema,
  tenantSamplingNumbersSchema,
  type StandardSamplingNumbers,
  type StandardPackSampling,
  type TenantSamplingNumbers,
} from '@loomtiq/contracts';
import { samplingPlanEdit, samplingPlanView, settableSamplingNumbers } from '@loomtiq/quality';
import {
  clearSetting,
  readEffective,
  setSetting,
  type SettingRecord,
  type SettingWrite,
} from '@loomtiq/settings';
import { parseInput } from './parse-input';
import { requireStandard } from './require-standard';
import { readerOf, writerOf, type SettingsHost, type SettingsRequest } from './signed-in';
import {
  NUMBERS_ATTRIBUTE,
  readStoredNumbers,
  SAMPLING_NUMBERS_GROUP,
  toStoredNumbers,
  type StandardWithPlan,
} from './sampling-numbers';
import { SETTINGS_HOST, STANDARDS_WITH_PLAN } from './tokens';
import { WriteErrorFilter } from './write-error.filter';

const VIEW = permissionKey(samplingPlanView);
const EDIT = permissionKey(samplingPlanEdit);

/**
 * The sampling numbers a tenant sets for the standards of its pack. They are one setting for the whole
 * tenant, so only a user assigned to all of it reads or writes them here.
 */
@UseFilters(new WriteErrorFilter())
@Controller('quality/sampling-numbers')
export class SamplingNumbersController {
  constructor(
    @Inject(SETTINGS_HOST) private readonly host: SettingsHost,
    @Inject(STANDARDS_WITH_PLAN) private readonly standards: readonly StandardWithPlan[],
  ) {}

  @Get()
  @RequirePermission(VIEW)
  list(): { ['data']: StandardPackSampling[] } {
    return { ['data']: standardPackSamplingListSchema.parse(this.standards.map(packSamplingOf)) };
  }

  @Get(':standardCode')
  @RequirePermission(VIEW)
  async read(
    @Req() request: SettingsRequest,
    @Param('standardCode') standardCode: string,
  ): Promise<{ ['data']: StandardSamplingNumbers }> {
    const chosen = requireStandard(this.standards, standardCode);
    const effective = await readEffective(readerOf(this.host, request), this.host.settings, {
      group: SAMPLING_NUMBERS_GROUP,
      unitId: null,
      subject: standardCode,
    });
    const numbers = effective.attributes.find(({ key }) => key === NUMBERS_ATTRIBUTE);
    if (!numbers) {
      throw new Error(`Setting group ${SAMPLING_NUMBERS_GROUP} has no ${NUMBERS_ATTRIBUTE}.`);
    }
    return {
      ['data']: standardSamplingNumbersSchema.parse({
        ...packSamplingOf(chosen),
        asOf: effective.asOf,
        current: numbers.own && tenantNumbersOf(numbers.own),
        planned: numbers.planned && tenantNumbersOf(numbers.planned),
      }),
    };
  }

  @Post(':standardCode')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(EDIT)
  async set(
    @Req() request: SettingsRequest,
    @Param('standardCode') standardCode: string,
    @Body() body: unknown,
  ): Promise<{ ['data']: TenantSamplingNumbers }> {
    requireStandard(this.standards, standardCode);
    const { numbers, ...change } = parseInput(setSamplingNumbersSchema, body);
    const caller = await writerOf(this.host, request);
    const record = await setSetting(caller, this.writeFor(caller.auth.tenantId), {
      ...change,
      subject: standardCode,
      value: toStoredNumbers(numbers),
    });
    return { ['data']: tenantNumbersOf(record) };
  }

  @Post(':standardCode/clear')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(EDIT)
  async clear(
    @Req() request: SettingsRequest,
    @Param('standardCode') standardCode: string,
    @Body() body: unknown,
  ): Promise<{ ['data']: TenantSamplingNumbers }> {
    requireStandard(this.standards, standardCode);
    const change = parseInput(clearSamplingNumbersSchema, body);
    const caller = await writerOf(this.host, request);
    const record = await clearSetting(caller, this.writeFor(caller.auth.tenantId), {
      ...change,
      subject: standardCode,
    });
    return { ['data']: tenantNumbersOf(record) };
  }

  private writeFor(tenantId: string): SettingWrite {
    return {
      deps: this.host.settings,
      permissionKey: EDIT,
      target: {
        group: SAMPLING_NUMBERS_GROUP,
        attribute: NUMBERS_ATTRIBUTE,
        unitId: null,
        tenantId,
      },
    };
  }
}

function packSamplingOf({ standard, plan }: StandardWithPlan) {
  return {
    standardCode: standard.code,
    label: standard.label,
    method: plan.method,
    packNumbers: settableSamplingNumbers.read(plan),
  };
}

function tenantNumbersOf({
  value,
  validFrom,
  validTo,
  version,
}: SettingRecord): TenantSamplingNumbers {
  return tenantSamplingNumbersSchema.parse({
    numbers: readStoredNumbers(value),
    validFrom,
    validTo,
    version,
  });
}
