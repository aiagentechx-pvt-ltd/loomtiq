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
  createAccountGroup,
  createLedger,
  createParty,
  listAccountGroups,
  listLedgerRows,
  listPartyRows,
  lookupLedgers,
  lookupParties,
  readAccountGroup,
  readGroupTypes,
  readLedger,
  readNextGroupNumber,
  readParty,
  setAccountGroupStatus,
  setLedgerStatus,
  setPartyStatus,
  updateAccountGroup,
  updateLedgerName,
  updatePartyName,
  type FinanceCaller,
  type FinanceWriteDeps,
} from '../application';
import {
  accountGroupEdit,
  accountGroupSave,
  accountGroupView,
  ledgerEdit,
  ledgerSave,
  ledgerView,
  partyEdit,
  partySave,
  partyView,
} from '../domain/permissions';
import type { FinanceCoreDeps } from './deps';
import { signedIn, type FinanceRequest } from './request';
import { FINANCE_CORE_DEPS } from './tokens';
import { WriteErrorFilter } from './write-error.filter';

/**
 * Finance core routes. The lookups need sign-in only; everything else holds
 * a `finance-core.<screen>.<action>` key. `lookups/*` and `next-number` come before `:id` so they
 * are not read as ids.
 */
@UseFilters(new WriteErrorFilter())
@Controller('finance-core')
export class FinanceCoreController {
  constructor(@Inject(FINANCE_CORE_DEPS) private readonly deps: FinanceCoreDeps) {}

  /* Account groups */

  @Get('account-group-types')
  @RequirePermission(permissionKey(accountGroupView))
  groupTypes() {
    return { data: readGroupTypes() };
  }

  @Get('account-groups')
  @RequirePermission(permissionKey(accountGroupView))
  async listGroups(@Req() request: FinanceRequest, @Query() query: unknown) {
    return { data: await listAccountGroups(reader(request, this.deps), query) };
  }

  @Get('account-groups/next-number')
  @RequirePermission(permissionKey(accountGroupView))
  async nextNumber(@Req() request: FinanceRequest, @Query() query: unknown) {
    return { data: await readNextGroupNumber(reader(request, this.deps), query) };
  }

  @Get('account-groups/:id')
  @RequirePermission(permissionKey(accountGroupView))
  async readGroup(@Req() request: FinanceRequest, @Param('id') id: string) {
    return { data: await readAccountGroup(reader(request, this.deps), id) };
  }

  @Post('companies/:companyId/account-groups')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(accountGroupSave))
  createGroup(
    @Req() request: FinanceRequest,
    @Param('companyId') companyId: string,
    @Body() body: unknown,
  ) {
    return createAccountGroup(writer(request, this.deps), companyId, body);
  }

  @Patch('account-groups/:id')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(accountGroupEdit))
  updateGroup(@Req() request: FinanceRequest, @Param('id') id: string, @Body() body: unknown) {
    return updateAccountGroup(writer(request, this.deps), id, body);
  }

  @Post('account-groups/:id/status')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(accountGroupEdit))
  groupStatus(@Req() request: FinanceRequest, @Param('id') id: string, @Body() body: unknown) {
    return setAccountGroupStatus(writer(request, this.deps), id, body);
  }

  /* Ledgers */

  @Get('ledgers')
  @RequirePermission(permissionKey(ledgerView))
  async listLedgers(@Req() request: FinanceRequest, @Query() query: unknown) {
    return { data: await listLedgerRows(reader(request, this.deps), query) };
  }

  @Get('ledgers/:id')
  @RequirePermission(permissionKey(ledgerView))
  async readLedger(@Req() request: FinanceRequest, @Param('id') id: string) {
    return { data: await readLedger(reader(request, this.deps), id) };
  }

  @Post('companies/:companyId/ledgers')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(ledgerSave))
  createLedger(
    @Req() request: FinanceRequest,
    @Param('companyId') companyId: string,
    @Body() body: unknown,
  ) {
    return createLedger(writer(request, this.deps), companyId, body);
  }

  @Patch('ledgers/:id')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(ledgerEdit))
  updateLedger(@Req() request: FinanceRequest, @Param('id') id: string, @Body() body: unknown) {
    return updateLedgerName(writer(request, this.deps), id, body);
  }

  @Post('ledgers/:id/status')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(ledgerEdit))
  ledgerStatus(@Req() request: FinanceRequest, @Param('id') id: string, @Body() body: unknown) {
    return setLedgerStatus(writer(request, this.deps), id, body);
  }

  /* Parties */

  @Get('parties')
  @RequirePermission(permissionKey(partyView))
  async listParties(@Req() request: FinanceRequest, @Query() query: unknown) {
    return { data: await listPartyRows(reader(request, this.deps), query) };
  }

  @Get('parties/:id')
  @RequirePermission(permissionKey(partyView))
  async readParty(@Req() request: FinanceRequest, @Param('id') id: string) {
    return { data: await readParty(reader(request, this.deps), id) };
  }

  @Post('companies/:companyId/parties')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(partySave))
  createParty(
    @Req() request: FinanceRequest,
    @Param('companyId') companyId: string,
    @Body() body: unknown,
  ) {
    return createParty(writer(request, this.deps), companyId, body);
  }

  @Patch('parties/:id')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(partyEdit))
  updateParty(@Req() request: FinanceRequest, @Param('id') id: string, @Body() body: unknown) {
    return updatePartyName(writer(request, this.deps), id, body);
  }

  @Post('parties/:id/status')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(partyEdit))
  partyStatus(@Req() request: FinanceRequest, @Param('id') id: string, @Body() body: unknown) {
    return setPartyStatus(writer(request, this.deps), id, body);
  }

  /* Lookups: sign-in only, active rows only */

  @Get('lookups/ledgers')
  @Authenticated()
  async ledgerLookup(@Req() request: FinanceRequest, @Query() query: unknown) {
    return { data: await lookupLedgers(reader(request, this.deps), query) };
  }

  @Get('lookups/parties')
  @Authenticated()
  async partyLookup(@Req() request: FinanceRequest, @Query() query: unknown) {
    return { data: await lookupParties(reader(request, this.deps), query) };
  }
}

function reader(request: FinanceRequest, deps: FinanceCoreDeps): FinanceCaller {
  return { db: deps.db, auth: signedIn(request).auth, resolver: deps.resolver };
}

function writer(request: FinanceRequest, deps: FinanceCoreDeps): FinanceWriteDeps {
  const principal = signedIn(request);
  return {
    db: deps.db,
    catalogue: deps.catalogue,
    resolver: deps.resolver,
    whereUsed: deps.whereUsed,
    auth: principal.auth,
    granted: principal.permissions,
    actor: { type: 'user', id: principal.auth.userId, label: principal.loginId },
  };
}
