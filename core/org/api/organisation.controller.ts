import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Patch,
  Post,
  Req,
  UseFilters,
} from '@nestjs/common';
import {
  Authenticated,
  AuthError,
  AuthErrorCode,
  permissionKey,
  RequirePermission,
} from '@loomtiq/auth';
import type { VerifiedAuthContext } from '@loomtiq/tenancy';
import type { OrganisationData } from '@loomtiq/contracts';
import {
  createOrganisation,
  readBranchLabels,
  readOrganisation,
  readOrganisationLabel,
  updateOrganisation,
} from '../application/organisation';
import type { OrgCaller } from '../application/records';
import type { OrgWriteDeps } from '../application/writes';
import { organisationEdit, organisationSave, organisationView } from '../domain/permissions';
import type { OrgDeps } from './deps';
import { ORG_DEPS } from './tokens';
import { WriteErrorFilter } from './write-error.filter';

interface OrganisationRequest {
  accessPrincipal?: {
    loginId: string;
    permissions: ReadonlySet<string>;
    auth: VerifiedAuthContext | null;
  };
}

@UseFilters(new WriteErrorFilter())
@Controller('master-data/organisation')
export class OrganisationController {
  constructor(@Inject(ORG_DEPS) private readonly deps: OrgDeps) {}

  @Get('label')
  @Authenticated()
  async label(@Req() request: OrganisationRequest): Promise<{ data: { name: string | null } }> {
    const data = await readOrganisationLabel(reader(request, this.deps));
    return { data };
  }

  @Get('branch-labels')
  @Authenticated()
  async branchLabels(
    @Req() request: OrganisationRequest,
  ): Promise<{ data: Awaited<ReturnType<typeof readBranchLabels>> }> {
    return { data: await readBranchLabels(reader(request, this.deps)) };
  }

  @Get()
  @RequirePermission(permissionKey(organisationView))
  async read(@Req() request: OrganisationRequest): Promise<{ data: OrganisationData | null }> {
    return { data: await readOrganisation(reader(request, this.deps)) };
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(organisationSave))
  create(
    @Req() request: OrganisationRequest,
    @Body() body: unknown,
  ): Promise<{ data: OrganisationData }> {
    return createOrganisation(writer(request, this.deps), body);
  }

  @Patch()
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(organisationEdit))
  update(
    @Req() request: OrganisationRequest,
    @Body() body: unknown,
  ): Promise<{ data: OrganisationData }> {
    return updateOrganisation(writer(request, this.deps), body);
  }
}

function reader(request: OrganisationRequest, deps: OrgDeps): OrgCaller {
  return { db: deps.db, auth: signedIn(request).auth, resolver: deps.resolver };
}

function writer(request: OrganisationRequest, deps: OrgDeps): OrgWriteDeps {
  const principal = signedIn(request);
  return {
    db: deps.db,
    catalogue: deps.catalogue,
    resolver: deps.resolver,
    auth: principal.auth,
    granted: principal.permissions,
    actor: { type: 'user', id: principal.auth.userId, label: principal.loginId },
  };
}

function signedIn(request: OrganisationRequest): {
  loginId: string;
  permissions: ReadonlySet<string>;
  auth: VerifiedAuthContext;
} {
  const principal = request.accessPrincipal;
  if (!principal?.auth) {
    throw new AuthError(
      AuthErrorCode.missingPermission,
      'Missing permission master-data.organisation.view.',
    );
  }
  return { loginId: principal.loginId, permissions: principal.permissions, auth: principal.auth };
}
