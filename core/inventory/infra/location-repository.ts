import { location } from './schema';

export interface LocationRecord {
  id: string;
  branchId: string;
  parentId: string | null;
  locationType: string;
  code: string;
  name: string;
  path: string;
  active: boolean;
  version: number;
  createdAt: Date;
  createdBy: string;
  updatedAt: Date;
  updatedBy: string;
}

export async function findLocation(tx: AppDatabase, id: string): Promise<LocationRecord | null> {
  const rows = await tx.select().from(location).where(eq(location.id, id)).limit(1);
  const row = rows[0];
  if (!row) {
    return null;
  }
  const {
    id: locationId,
    branchId,
    parentId,
    locationType,
    code,
    name,
    path,
    active,
    version,
    createdAt,
    createdBy,
    updatedAt,
    updatedBy,
  } = row;
  return {
    id: locationId,
    branchId,
    parentId,
    locationType,
    code,
    name,
    path,
    active,
    version,
    createdAt,
    createdBy,
    updatedAt,
    updatedBy,
  };
}

export async function insertLocation(
  tx: AppDatabase,
  input: {
    id: string;
    branchId: string;
    parentId: string | null;
    locationType: string;
    code: string;
    name: string;
    path: string;
    tenantId: string;
    actorId: string;
    at: Date;
  },
): Promise<void> {
  await tx.insert(location).values({
    id: input.id,
    tenantId: input.tenantId,
    branchId: input.branchId,
    parentId: input.parentId,
    locationType: input.locationType,
    code: input.code,
    name: input.name,
    path: input.path,
    active: true,
    version: 1,
    createdAt: input.at,
    createdBy: input.actorId,
    updatedAt: input.at,
    updatedBy: input.actorId,
  });
}
