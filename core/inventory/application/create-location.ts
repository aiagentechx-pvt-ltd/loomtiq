import type { z } from 'zod';
import { permissionKey } from '@loomtiq/auth';
import {
  createLocationSchema,
  locationResultSchema,
  type CreateLocationInput,
} from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { isUniqueViolation, type CommandDefinition } from '@loomtiq/write';
import { locationPath } from '../domain/location-path';
import { locationSave } from '../domain/permissions';
import { findLocation, insertLocation } from '../infra/location-repository';
import { refuse } from './line-support';

type LocationResult = z.infer<typeof locationResultSchema>;

const PARENT_NOT_FOUND = 'The parent location was not found in this branch.';
const CODE_TAKEN = 'Another location with this code already exists under the same parent.';

export interface CreateLocationFactoryInput {
  /** The principal's active branch, never a body field. */
  readonly branchId: string;
}

/** Creates a physical location in the branch, with its path from the codes above it. */
export function createLocationCommand(
  factory: CreateLocationFactoryInput,
): CommandDefinition<CreateLocationInput, LocationResult> {
  return {
    module: 'inventory',
    name: 'create_location',
    permission: { kind: 'catalogue', key: permissionKey(locationSave) },
    schema: createLocationSchema,
    commandId: (input) => input.commandId,
    resultSchema: locationResultSchema,
    handle: async ({ input, tx, stamp, scope }) => {
      if (!scope.branchIds.includes(factory.branchId)) {
        refuse('branch', 'The branch is outside your scope.', factory.branchId);
      }
      const parent = input.parentId === null ? null : await findLocation(tx, input.parentId);
      if (input.parentId !== null && parent?.branchId !== factory.branchId) {
        refuse('parentId', PARENT_NOT_FOUND, input.parentId);
      }
      const locationId = uuidv7();
      const path = locationPath(parent?.path ?? null, input.code);
      try {
        await insertLocation(tx, {
          id: locationId,
          branchId: factory.branchId,
          parentId: input.parentId,
          locationType: input.locationType,
          code: input.code,
          name: input.name,
          path,
          tenantId: stamp.tenantId,
          actorId: stamp.actorId,
          at: stamp.at,
        });
      } catch (error) {
        if (isUniqueViolation(error)) {
          refuse('code', CODE_TAKEN, input.code);
        }
        throw error;
      }
      return {
        result: { commandId: input.commandId, locationId, path },
        auditedRows: [
          {
            entity: 'location',
            entityId: locationId,
            action: 'insert',
            branchId: factory.branchId,
            fields: [
              { field: 'code', after: input.code },
              { field: 'path', after: path },
            ],
          },
        ],
      };
    },
  };
}
