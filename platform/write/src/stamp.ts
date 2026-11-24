/** Columns the server sets. Callers do not copy these from the request. */
export interface WriteStamp {
  readonly tenantId: string;
  readonly actorId: string;
  readonly at: Date;
  readonly version: number;
}

export function stampInsert(stamp: WriteStamp): {
  tenantId: string;
  createdBy: string;
  createdAt: Date;
  updatedBy: string;
  updatedAt: Date;
  version: number;
} {
  return {
    tenantId: stamp.tenantId,
    createdBy: stamp.actorId,
    createdAt: stamp.at,
    updatedBy: stamp.actorId,
    updatedAt: stamp.at,
    version: stamp.version,
  };
}

export function stampUpdate(stamp: WriteStamp): {
  updatedBy: string;
  updatedAt: Date;
  version: number;
} {
  return {
    updatedBy: stamp.actorId,
    updatedAt: stamp.at,
    version: stamp.version,
  };
}
