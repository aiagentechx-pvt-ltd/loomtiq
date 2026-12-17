import { z } from 'zod';
import { commandEnvelope, commandId, linesOf } from './inventory-commands';
import { materialRequestStates } from './inventory-material-request';
import { quantitySchema } from './inventory-read';

const id = z.uuid();

/** One place for the endpoint path, so the screens, the floor app and the API cannot drift apart. */
export const unitIssuePaths = {
  issueUnits: '/v1/inventory/material-requests/issue-units',
} as const;

export const unitIssueMessages = {
  unitsRepeated: 'Each handling unit can be issued once per command.',
} as const;

/**
 * Whole handling units (rolls) issued to a material request's place against its lines, with no
 * reservation first (INV-M2-T23b). Each line names the request line the unit's stock counts for.
 */
export const issueUnitsAgainstRequestCommandSchema = z
  .object({
    ...commandEnvelope,
    materialRequestId: id,
    lines: linesOf(z.object({ requestLineId: id, handlingUnitId: id })),
  })
  .refine(
    (command) =>
      new Set(command.lines.map((line) => line.handlingUnitId)).size === command.lines.length,
    { message: unitIssueMessages.unitsRepeated, path: ['lines'] },
  );

export const issueUnitsAgainstRequestResultSchema = z.object({
  commandId,
  movementId: id,
  requestState: z.enum(materialRequestStates),
  /** One entry per stock key moved, with the base quantity it counted for its request line. */
  lines: z.array(
    z.object({
      requestLineId: id,
      handlingUnitId: id,
      fromStockKeyId: id,
      toStockKeyId: id,
      issued: quantitySchema,
    }),
  ),
});

export type IssueUnitsAgainstRequestCommand = z.infer<typeof issueUnitsAgainstRequestCommandSchema>;
export type IssueUnitsAgainstRequestResult = z.infer<typeof issueUnitsAgainstRequestResultSchema>;
