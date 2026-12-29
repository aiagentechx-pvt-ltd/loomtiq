import { inspectionAssigneesSchema, type InspectionAssignees } from '@loomtiq/contracts';
import { inTenantScope, type QualityReader } from './read-worklist';

/** The people a request of the active branch can be given to. */
export async function readAssignees(reader: QualityReader): Promise<InspectionAssignees> {
  return inTenantScope(reader, async (tx) => {
    const people = (await reader.ports.listAssignees?.(tx, reader.branchId)) ?? [];
    return inspectionAssigneesSchema.parse({ people });
  });
}
