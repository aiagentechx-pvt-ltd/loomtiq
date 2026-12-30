import { HttpStatus } from '@nestjs/common';
import { storedFileHeaders } from '@loomtiq/files';
import type { WriteCaller } from '@loomtiq/write';
import { invalid } from '../application/errors';
import type { DatedCommandOptions, PurchasingCommandOptions } from '../application/options';
import type { PurchasingReadCaller } from '../application/read-support';
import type { PurchasingDeps } from './deps';
import { activeBranch, signedIn, type PurchasingRequest, type SignedIn } from './request';

export interface PhotoResponse {
  status: (code: number) => PhotoResponse;
  setHeader: (name: string, value: string | number) => PhotoResponse;
  end: (body: Uint8Array) => void;
}

export function reader(request: PurchasingRequest, deps: PurchasingDeps): PurchasingReadCaller {
  return {
    db: deps.db,
    auth: signedIn(request).auth,
    resolver: deps.resolver,
    ports: deps.ports,
    partyId: signedIn(request).partyId,
    activeBranchId: signedIn(request).activeBranchId,
    ...(deps.businessDateOf ? { businessDateOf: deps.businessDateOf } : {}),
    ...(deps.now ? { now: deps.now } : {}),
  };
}

export async function writeCaller(principal: SignedIn, deps: PurchasingDeps): Promise<WriteCaller> {
  return {
    db: deps.db,
    catalogue: deps.catalogue,
    resolver: deps.resolver,
    auth: principal.auth,
    granted: principal.permissions,
    scope: await deps.resolver.resolve(principal.auth),
    actor: { type: 'user', id: principal.auth.userId, label: principal.loginId },
  };
}

export async function commandOptions(
  principal: SignedIn,
  deps: PurchasingDeps,
): Promise<PurchasingCommandOptions> {
  const branchId = activeBranch(principal);
  return {
    branchId,
    companyId: await deps.ports.companyOfBranch(principal.auth, branchId),
    ports: deps.ports,
    granted: principal.permissions,
    partyId: principal.partyId,
  };
}

/** The options of a command that stamps the business date, read here before its transaction starts. */
export async function datedCommandOptions(
  principal: SignedIn,
  deps: PurchasingDeps,
): Promise<DatedCommandOptions> {
  const options = await commandOptions(principal, deps);
  if (!deps.businessDateOf) {
    throw invalid('businessDate', 'The host gave no business date, so this cannot be worked out.');
  }
  return { ...options, businessDate: await deps.businessDateOf(options.branchId) };
}

/** The id in the URL is the document; a body that names another one is refused. */
export function assertSameDocument(
  urlId: string,
  body: unknown,
  idField: 'claimId' | 'expectedReceiptId' | 'goodsReceiptId' | 'purchaseOrderId',
): void {
  const bodyId = typeof body === 'object' && body !== null ? Reflect.get(body, idField) : undefined;
  if (bodyId !== urlId) {
    throw invalid(idField, 'The id in the address and in the body must be the same.');
  }
}

/** Bytes of a stored or built file with the shared Content-Disposition headers. */
export function sendStoredFile(
  response: PhotoResponse,
  file: { name: string; contentType: string; body: Uint8Array },
): void {
  const headers = storedFileHeaders({
    name: file.name,
    contentType: file.contentType,
    sizeInBytes: file.body.length,
  });
  response.status(HttpStatus.OK);
  for (const [name, value] of Object.entries(headers)) {
    response.setHeader(name, value);
  }
  response.end(file.body);
}
