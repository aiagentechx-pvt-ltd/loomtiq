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
  Query,
  Req,
  UseFilters,
} from '@nestjs/common';
import { permissionKey, RequirePermission, type PermissionCatalogue } from '@loomtiq/auth';
import type { AppDatabase } from '@loomtiq/db';
import {
  clearSetting,
  readAttributeValues,
  readEffective,
  setSetting,
  type SettingsDeps,
} from '@loomtiq/settings';
import type { ScopeResolver, VerifiedAuthContext } from '@loomtiq/tenancy';
import {
  fieldsFromIssues,
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
  type WriteCaller,
} from '@loomtiq/write';
import {
  attributeValuesSchema,
  effectiveSettingsSchema,
  settingGroupListSchema,
  settingRecordSchema,
  settingScopeSchema,
  settingsQuerySchema,
  type AttributeValues,
  type EffectiveSettings,
  type SettingGroup,
  type SettingRecordData,
  type SettingsQuery,
} from '@loomtiq/contracts';
import { settingsEdit, settingsView } from './permissions';
import { SETTINGS_HOST } from './tokens';
import { WriteErrorFilter } from './write-error.filter';

export interface SettingsHost {
  readonly db: AppDatabase;
  readonly catalogue: PermissionCatalogue;
  readonly resolver: ScopeResolver;
  readonly settings: SettingsDeps;
}

interface SettingsRequest {
  accessPrincipal?: {
    loginId: string;
    permissions: ReadonlySet<string>;
    auth: VerifiedAuthContext | null;
  };
}

const VIEW = permissionKey(settingsView);
const EDIT = permissionKey(settingsEdit);

/** Scope rules and locks are enforced in `@loomtiq/settings`; this class maps HTTP. */
@UseFilters(new WriteErrorFilter())
@Controller('settings')
export class SettingsController {
  constructor(@Inject(SETTINGS_HOST) private readonly host: SettingsHost) {}

  @Get('groups')
  @RequirePermission(VIEW)
  groups(): { data: SettingGroup[] } {
    const groups = this.host.settings.registry.list().map((group) => ({
      key: group.key,
      labelKey: group.labelKey,
      subject: group.subject ?? null,
      attributes: Object.entries(group.attributes).map(([key, attribute]) => ({
        key,
        labelKey: attribute.labelKey,
        type: typeOf(attribute),
        default: attribute.default,
        levels: [...attribute.levels],
      })),
    }));
    return { data: settingGroupListSchema.parse(groups) };
  }

  @Get(':group/effective')
  @RequirePermission(VIEW)
  async effective(
    @Req() request: SettingsRequest,
    @Param('group') group: string,
    @Query() query: unknown,
  ): Promise<{ data: EffectiveSettings }> {
    const parsed = parseQuery(query);
    const result = await readEffective(this.reader(request), this.host.settings, {
      group,
      unitId: parsed.unitId ?? null,
      subject: parsed.subject,
      asOf: parsed.asOf,
    });
    return { data: effectiveSettingsSchema.parse(result) };
  }

  @Get(':group/:attribute/values')
  @RequirePermission(VIEW)
  async values(
    @Req() request: SettingsRequest,
    @Param('group') group: string,
    @Param('attribute') attribute: string,
    @Query() query: unknown,
  ): Promise<{ data: AttributeValues }> {
    const parsed = parseQuery(query);
    const result = await readAttributeValues(this.reader(request), this.host.settings, {
      group,
      attribute,
      unitId: parsed.unitId ?? null,
      subject: parsed.subject,
      asOf: parsed.asOf,
    });
    return { data: attributeValuesSchema.parse(result) };
  }

  @Put(':group/:attribute/:scope')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(EDIT)
  async set(
    @Req() request: SettingsRequest,
    @Param('group') group: string,
    @Param('attribute') attribute: string,
    @Param('scope') scope: string,
    @Body() body: unknown,
  ): Promise<{ data: SettingRecordData }> {
    const { caller, auth } = await this.writer(request);
    const record = await setSetting(
      caller,
      {
        deps: this.host.settings,
        permissionKey: EDIT,
        target: { group, attribute, unitId: scopeUnit(scope), tenantId: auth.tenantId },
      },
      body,
    );
    return { data: settingRecordSchema.parse(record) };
  }

  @Post(':group/:attribute/:scope/clear')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(EDIT)
  async clear(
    @Req() request: SettingsRequest,
    @Param('group') group: string,
    @Param('attribute') attribute: string,
    @Param('scope') scope: string,
    @Body() body: unknown,
  ): Promise<{ data: SettingRecordData }> {
    const { caller, auth } = await this.writer(request);
    const record = await clearSetting(
      caller,
      {
        deps: this.host.settings,
        permissionKey: EDIT,
        target: { group, attribute, unitId: scopeUnit(scope), tenantId: auth.tenantId },
      },
      body,
    );
    return { data: settingRecordSchema.parse(record) };
  }

  private reader(request: SettingsRequest) {
    return { db: this.host.db, auth: signedIn(request).auth, resolver: this.host.resolver };
  }

  private async writer(
    request: SettingsRequest,
  ): Promise<{ caller: WriteCaller; auth: VerifiedAuthContext }> {
    const principal = signedIn(request);
    return {
      auth: principal.auth,
      caller: {
        db: this.host.db,
        catalogue: this.host.catalogue,
        resolver: this.host.resolver,
        auth: principal.auth,
        granted: principal.permissions,
        scope: await this.host.resolver.resolve(principal.auth),
        actor: { type: 'user', id: principal.auth.userId, label: principal.loginId },
      },
    };
  }
}

function signedIn(request: SettingsRequest): {
  loginId: string;
  permissions: ReadonlySet<string>;
  auth: VerifiedAuthContext;
} {
  const principal = request.accessPrincipal;
  if (!principal?.auth) {
    throw new WriteError(WriteErrorCode.notFound, writeErrorMessage(WriteErrorCode.notFound));
  }
  return { loginId: principal.loginId, permissions: principal.permissions, auth: principal.auth };
}

function parseQuery(query: unknown): SettingsQuery {
  const parsed = settingsQuerySchema.safeParse(query);
  if (!parsed.success) {
    throw new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
      fields: fieldsFromIssues(parsed.error.issues),
    });
  }
  return parsed.data;
}

/** `tenant` is the tenant itself (null). Anything else must be a unit id. */
function scopeUnit(scope: string): string | null {
  const parsed = settingScopeSchema.safeParse(scope);
  if (!parsed.success) {
    throw new WriteError(WriteErrorCode.notFound, writeErrorMessage(WriteErrorCode.notFound));
  }
  return parsed.data === 'tenant' ? null : parsed.data;
}

function typeOf(attribute: {
  kind: string;
  min?: number;
  max?: number;
  maxLength?: number;
  options?: readonly string[];
  names?: readonly string[];
}): SettingGroup['attributes'][number]['type'] {
  switch (attribute.kind) {
    case 'integer':
      return {
        kind: 'integer',
        ...(attribute.min !== undefined ? { min: attribute.min } : {}),
        ...(attribute.max !== undefined ? { max: attribute.max } : {}),
      };
    case 'text':
      return {
        kind: 'text',
        ...(attribute.maxLength !== undefined ? { maxLength: attribute.maxLength } : {}),
      };
    case 'enum':
      return { kind: 'enum', options: [...(attribute.options ?? [])] };
    case 'decimal':
      return { kind: 'decimal' };
    case 'decimals':
      return { kind: 'decimals', names: [...(attribute.names ?? [])] };
    default:
      return { kind: 'boolean' };
  }
}
