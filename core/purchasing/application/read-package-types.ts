import { packageTypesSchema } from '@loomtiq/contracts';
import type { z } from 'zod';
import type { PurchasingPorts } from './ports';

/** The package types an expected receipt may declare, as the edition's pack words them. */
export function readPackageTypes(
  ports: Pick<PurchasingPorts, 'packageTypes'>,
): z.infer<typeof packageTypesSchema> {
  return packageTypesSchema.parse({ rows: ports.packageTypes() });
}
