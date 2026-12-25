import { z } from 'zod';
import {
  commandEnvelope,
  commandId,
  commandStockLineSchema,
  handlingUnitInputSchema,
  linesOf,
  movementResultSchema,
  placeResultSchema,
  positiveQuantity,
  sourceDocumentSchema,
} from './inventory-commands';
import { holdReasonCodeSchema } from './inventory-hold-reasons';

const id = z.uuid();

/** One place for the endpoint paths, so the screens, the floor app and the API cannot drift apart. */
export const handlingUnitPaths = {
  pack: '/v1/inventory/movements/pack',
  unpack: '/v1/inventory/movements/unpack',
  putAway: '/v1/inventory/movements/put-away-handling-units',
  transfer: '/v1/inventory/movements/transfer-handling-units',
  issueToProduction: '/v1/inventory/movements/issue-handling-units-to-production',
  returnFromProduction: '/v1/inventory/movements/return-handling-units-from-production',
  shipUnits: '/v1/inventory/movements/ship-handling-units',
  changeStatus: '/v1/inventory/movements/change-handling-unit-status',
  /** Not a movement (ADR-0028 D6), so not under `movements/`. */
  nest: '/v1/inventory/handling-units/nest',
  parent: '/v1/inventory/handling-units/parent',
} as const;

export const handlingUnitMessages = {
  repeated: 'A handling unit is listed twice.',
  ownParent: 'A handling unit cannot be its own parent.',
} as const;

export const handlingUnitErrors = {
  moveRequired: {
    code: 'handling_unit_move_required',
    message: 'This stock is in a handling unit. Move the whole unit, or unpack it first.',
  },
  full: {
    code: 'handling_unit_full',
    message: 'This handling unit cannot hold another stock line.',
  },
  tooLarge: {
    code: 'handling_unit_too_large',
    message:
      'These handling units hold more stock lines than one movement allows. Move them in smaller groups.',
  },
  notHere: {
    code: 'handling_unit_not_here',
    message: 'The stock and the handling unit are not in the same place.',
  },
  nestingNotAllowed: {
    code: 'nesting_not_allowed',
    message: 'This type of handling unit cannot go inside that one.',
  },
  typeMismatch: {
    code: 'handling_unit_type_mismatch',
    message: 'A handling unit with this code already exists with another type.',
  },
} as const;

export const moveHandlingUnitsCommandSchema = z
  .object({
    ...commandEnvelope,
    sourceDocument: sourceDocumentSchema.nullable().default(null),
    lines: linesOf(z.object({ handlingUnitId: id, toLocationId: id })),
  })
  .refine(
    (command) =>
      new Set(command.lines.map((line) => line.handlingUnitId)).size === command.lines.length,
    { message: handlingUnitMessages.repeated, path: ['lines'] },
  );

/** A stock key the caller expects in a unit's tree, with its whole on-hand in the item's base unit. */
const expectedContentSchema = z.object({ stockKeyId: id, baseQuantity: positiveQuantity });

/**
 * Whole units leave the building; the source document is required, as for `ship`. A line may say
 * what its unit is expected to hold: the shipment is refused when the unit holds anything else.
 * Optional with no default, so a body without it keeps its receipt.
 */
export const shipHandlingUnitsCommandSchema = z
  .object({
    ...commandEnvelope,
    sourceDocument: sourceDocumentSchema,
    lines: linesOf(
      z.object({ handlingUnitId: id, expectedContents: linesOf(expectedContentSchema).optional() }),
    ),
  })
  .refine(
    (command) =>
      new Set(command.lines.map((line) => line.handlingUnitId)).size === command.lines.length,
    { message: handlingUnitMessages.repeated, path: ['lines'] },
  );

const wholeUnitLines = linesOf(z.object({ handlingUnitId: id }));

/**
 * Holds whole units for a reason, or frees units a person held. Everything in a unit changes, the
 * units nested in it too. The kinds are strict, so a release that names a reason is refused.
 */
export const changeHandlingUnitStatusCommandSchema = z
  .discriminatedUnion('change', [
    z.strictObject({
      ...commandEnvelope,
      change: z.literal('hold'),
      reasonCode: holdReasonCodeSchema,
      lines: wholeUnitLines,
    }),
    z.strictObject({
      ...commandEnvelope,
      change: z.literal('release'),
      lines: wholeUnitLines,
    }),
  ])
  .refine(
    (command) =>
      new Set(command.lines.map((line) => line.handlingUnitId)).size === command.lines.length,
    { message: handlingUnitMessages.repeated, path: ['lines'] },
  );

const packTargetSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('existing'), handlingUnitId: id }),
  handlingUnitInputSchema.extend({ kind: z.literal('new') }),
]);

/** Same place and status; only the handling unit changes. Reversible (D7). */
export const packCommandSchema = z.object({
  ...commandEnvelope,
  handlingUnit: packTargetSchema,
  lines: linesOf(commandStockLineSchema),
});
export const unpackCommandSchema = z.object({
  ...commandEnvelope,
  lines: linesOf(commandStockLineSchema),
});

/** Not a movement: an audited change of the parent (D6). Null takes the unit out. */
export const nestHandlingUnitCommandSchema = z
  .object({ commandId, handlingUnitId: id, parentHandlingUnitId: id.nullable() })
  .refine((command) => command.handlingUnitId !== command.parentHandlingUnitId, {
    message: handlingUnitMessages.ownParent,
    path: ['parentHandlingUnitId'],
  });

export const packResultSchema = placeResultSchema.extend({ handlingUnitId: id });
export const moveHandlingUnitsResultSchema = movementResultSchema.extend({
  lines: z.array(
    z.object({
      handlingUnitId: id,
      lineId: id,
      fromStockKeyId: id,
      toStockKeyId: id,
    }),
  ),
});
export const nestHandlingUnitResultSchema = z.object({
  commandId,
  handlingUnitId: id,
  parentHandlingUnitId: id.nullable(),
});

export type MoveHandlingUnitsCommand = z.infer<typeof moveHandlingUnitsCommandSchema>;
export type ShipHandlingUnitsCommand = z.infer<typeof shipHandlingUnitsCommandSchema>;
export type ChangeHandlingUnitStatusCommand = z.infer<typeof changeHandlingUnitStatusCommandSchema>;
export type PackCommand = z.infer<typeof packCommandSchema>;
export type UnpackCommand = z.infer<typeof unpackCommandSchema>;
export type NestHandlingUnitCommand = z.infer<typeof nestHandlingUnitCommandSchema>;
export type PackResult = z.infer<typeof packResultSchema>;
export type MoveHandlingUnitsResult = z.infer<typeof moveHandlingUnitsResultSchema>;
export type NestHandlingUnitResult = z.infer<typeof nestHandlingUnitResultSchema>;
