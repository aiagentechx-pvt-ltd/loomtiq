import { eq } from 'drizzle-orm';
import type { IamDatabase } from './db.js';
import { organizationHost } from './schema.js';

/**
 * A request Host header as a customer key: lower case, no port, no trailing dot.
 * Returns null when the header is missing or cannot be a host name.
 */
export function normaliseHost(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') {
    return null;
  }
  let host = raw.trim().toLowerCase();
  if (host.startsWith('[')) {
    const end = host.indexOf(']');
    host = end === -1 ? '' : host.slice(0, end + 1);
  } else {
    const colon = host.indexOf(':');
    host = colon === -1 ? host : host.slice(0, colon);
  }
  host = host.replace(/\.$/, '');
  return /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*|\[[0-9a-f:.]+\])$/.test(
    host,
  )
    ? host
    : null;
}

/** The customer (IAM organisation) that owns the host, or null for an unknown host. */
export async function findOrganizationIdByHost(
  db: IamDatabase,
  rawHost: string | null | undefined,
): Promise<string | null> {
  const host = normaliseHost(rawHost);
  if (host === null) {
    return null;
  }
  const rows = await db
    .select({ organizationId: organizationHost.organizationId })
    .from(organizationHost)
    .where(eq(organizationHost.host, host))
    .limit(1);
  return rows[0]?.organizationId ?? null;
}

/** Stores a host name against a customer. Storing the same host for the same customer again is a no-op. */
export async function addOrganizationHost(
  db: IamDatabase,
  organizationId: string,
  rawHost: string,
): Promise<void> {
  const host = normaliseHost(rawHost);
  if (host === null) {
    throw new Error(`${rawHost} is not a valid host name`);
  }
  const owner = await findOrganizationIdByHost(db, host);
  if (owner !== null && owner !== organizationId) {
    throw new Error(`The host ${host} already belongs to another customer`);
  }
  if (owner === null) {
    await db.insert(organizationHost).values({ organizationId, host });
  }
}
