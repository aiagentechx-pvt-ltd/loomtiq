import { stockStatuses } from '@loomtiq/contracts';
import { z } from 'zod';
import { locationTypes, locationTypeSchema, type LocationType } from './location-type';

const movementTypeKeyLength = 40;

const code = z
  .string()
  .min(1, 'Key is required.')
  .max(movementTypeKeyLength, `Key must be at most ${movementTypeKeyLength} characters.`)
  .regex(/^[a-z0-9_]+$/, 'Key uses lowercase letters, digits and underscores.');

const permissionKeyPattern = /^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*\.[a-z]+$/;

const stockStatusSchema = z.enum(stockStatuses);

type StockStatus = z.infer<typeof stockStatusSchema>;

const routeSchema = z.object({
  from: z.array(locationTypeSchema).min(1, 'Route sources must list at least one location type.'),
  to: z.array(locationTypeSchema).min(1, 'Route targets must list at least one location type.'),
});

const keptOrChanged = z.enum(['kept', 'changed']);
const requirement = z.enum(['required', 'optional', 'none']);

/** Inventory design §6.11: what one movement type allows on a line. */
export const movementTypeSchema = z.object({
  key: code,
  routes: z.array(routeSchema).min(1, 'Routes must list at least one route.'),
  statuses: z.array(stockStatusSchema).min(1, 'Statuses must list at least one status.'),
  status: keptOrChanged,
  location: keptOrChanged,
  reason: requirement,
  sourceDocument: requirement,
  affectsValuation: z.boolean(),
  reversible: z.boolean(),
  permissionKey: z
    .string()
    .regex(permissionKeyPattern, 'Permission key has the shape module.menu.action.'),
});

export type MovementType = z.infer<typeof movementTypeSchema>;

export const movementTypesSchema = z
  .array(movementTypeSchema)
  .min(1, 'Movement types must list at least one type.')
  .superRefine((types, ctx) => {
    const seenKeys = new Set<string>();
    types.forEach((type, index) => {
      if (seenKeys.has(type.key)) {
        ctx.addIssue({
          code: 'custom',
          path: [index, 'key'],
          message: `Movement type "${type.key}" is listed twice.`,
        });
      }
      seenKeys.add(type.key);
    });
  });

const placedLocationTypes = [
  'storage',
  'receiving',
  'staging',
  'quality',
  'production',
] as const satisfies readonly LocationType[];

/**
 * Only the key string is held here; INV-T20 registers the permissions. The
 * action is `save` because the permission catalogue has no `post`.
 */
function savePermission(menu: string): string {
  return `inventory.${menu}.save`;
}

/**
 * Core movement types: receipt through M1 issue, ship, scrap, opening, production and reversal,
 * then pack and unpack (only the handling unit changes, ADR-0028 D7).
 */
export const coreMovementTypes: readonly MovementType[] = [
  {
    key: 'receipt',
    routes: [{ from: ['supplier'], to: ['receiving', 'storage', 'quality'] }],
    statuses: ['available', 'quality_hold'],
    status: 'kept',
    location: 'changed',
    reason: 'none',
    sourceDocument: 'optional',
    affectsValuation: true,
    reversible: true,
    permissionKey: savePermission('receipt'),
  },
  {
    key: 'put_away',
    routes: [{ from: ['receiving', 'quality', 'staging'], to: ['storage', 'staging'] }],
    statuses: [...stockStatuses],
    status: 'kept',
    location: 'changed',
    reason: 'none',
    sourceDocument: 'none',
    affectsValuation: false,
    reversible: true,
    permissionKey: savePermission('put-away'),
  },
  {
    key: 'transfer',
    routes: [{ from: [...placedLocationTypes], to: [...placedLocationTypes] }],
    statuses: [...stockStatuses],
    status: 'kept',
    location: 'changed',
    reason: 'none',
    sourceDocument: 'optional',
    affectsValuation: false,
    reversible: true,
    permissionKey: savePermission('transfer'),
  },
  {
    key: 'adjustment',
    routes: [
      { from: ['adjustment'], to: ['storage', 'quality', 'staging'] },
      { from: ['storage', 'quality', 'staging'], to: ['adjustment'] },
    ],
    statuses: [...stockStatuses],
    status: 'kept',
    location: 'changed',
    reason: 'required',
    sourceDocument: 'none',
    affectsValuation: true,
    reversible: true,
    permissionKey: savePermission('adjustment'),
  },
  {
    key: 'status_change',
    routes: [{ from: [...placedLocationTypes], to: [...placedLocationTypes] }],
    statuses: [...stockStatuses],
    status: 'changed',
    location: 'kept',
    reason: 'required',
    sourceDocument: 'none',
    affectsValuation: false,
    reversible: true,
    permissionKey: savePermission('status-change'),
  },
  {
    key: 'issue_production',
    routes: [{ from: ['storage', 'staging'], to: ['production'] }],
    statuses: ['available'],
    status: 'kept',
    location: 'changed',
    reason: 'none',
    sourceDocument: 'optional',
    affectsValuation: false,
    reversible: true,
    permissionKey: savePermission('issue-production'),
  },
  {
    key: 'return_production',
    routes: [{ from: ['production'], to: ['storage', 'staging', 'quality'] }],
    statuses: ['available', 'quality_hold'],
    status: 'kept',
    location: 'changed',
    reason: 'none',
    sourceDocument: 'optional',
    affectsValuation: false,
    reversible: true,
    permissionKey: savePermission('return-production'),
  },
  {
    key: 'issue_general',
    routes: [{ from: ['storage', 'staging'], to: ['consumption'] }],
    statuses: ['available'],
    status: 'kept',
    location: 'changed',
    reason: 'required',
    sourceDocument: 'none',
    affectsValuation: true,
    reversible: true,
    permissionKey: savePermission('issue-general'),
  },
  {
    key: 'ship',
    routes: [{ from: ['storage', 'staging'], to: ['customer'] }],
    statuses: ['available'],
    status: 'kept',
    location: 'changed',
    reason: 'none',
    sourceDocument: 'required',
    affectsValuation: true,
    reversible: true,
    permissionKey: savePermission('ship'),
  },
  {
    key: 'scrap',
    routes: [{ from: ['storage', 'quality', 'staging', 'production'], to: ['scrap'] }],
    statuses: [...stockStatuses],
    status: 'kept',
    location: 'changed',
    reason: 'required',
    sourceDocument: 'none',
    affectsValuation: true,
    reversible: true,
    permissionKey: savePermission('scrap'),
  },
  {
    key: 'opening_balance',
    routes: [{ from: ['opening'], to: ['storage', 'quality', 'staging', 'production'] }],
    statuses: ['available', 'quality_hold'],
    status: 'kept',
    location: 'changed',
    reason: 'none',
    sourceDocument: 'none',
    affectsValuation: true,
    reversible: true,
    permissionKey: savePermission('opening-balance'),
  },
  {
    key: 'production',
    routes: [
      { from: ['production'], to: ['consumption'] },
      { from: ['production_output'], to: ['storage', 'staging', 'quality', 'production'] },
    ],
    statuses: ['available', 'quality_hold'],
    status: 'kept',
    location: 'changed',
    reason: 'none',
    sourceDocument: 'required',
    affectsValuation: true,
    reversible: true,
    permissionKey: savePermission('production'),
  },
  {
    key: 'reversal',
    routes: [{ from: [...locationTypes], to: [...locationTypes] }],
    statuses: [...stockStatuses],
    status: 'kept',
    location: 'changed',
    reason: 'required',
    sourceDocument: 'optional',
    affectsValuation: true,
    reversible: false,
    permissionKey: savePermission('reversal'),
  },
  {
    key: 'pack',
    routes: [{ from: [...placedLocationTypes], to: [...placedLocationTypes] }],
    statuses: [...stockStatuses],
    status: 'kept',
    location: 'kept',
    reason: 'none',
    sourceDocument: 'none',
    affectsValuation: false,
    reversible: true,
    permissionKey: savePermission('pack'),
  },
  {
    key: 'unpack',
    routes: [{ from: [...placedLocationTypes], to: [...placedLocationTypes] }],
    statuses: [...stockStatuses],
    status: 'kept',
    location: 'kept',
    reason: 'none',
    sourceDocument: 'none',
    affectsValuation: false,
    reversible: true,
    permissionKey: savePermission('unpack'),
  },
];

interface LineEnd {
  readonly locationId: string;
  readonly locationType: LocationType;
  readonly status: StockStatus;
}

/** The types that bring stock in from outside. Every other type moves stock that is already here. */
export const inboundTypeKeys: readonly string[] = [
  'receipt',
  'opening_balance',
  'production',
  'adjustment',
];

/** The types that change the handling unit of stock. */
export const repackingTypeKeys: readonly string[] = ['pack', 'unpack'];

export interface MovementLine {
  readonly from: LineEnd;
  readonly to: LineEnd;
  readonly reasonCode: string | null;
  readonly sourceDocumentType: string | null;
}

/** One rule a line breaks, with the value that broke it. */
export interface MovementLineProblem {
  readonly problem:
    | 'route_not_allowed'
    | 'status_not_allowed'
    | 'status_must_change'
    | 'status_must_stay'
    | 'location_must_change'
    | 'location_must_stay'
    | 'reason_required'
    | 'reason_not_allowed'
    | 'source_document_required'
    | 'source_document_not_allowed';
  readonly value: string;
}

function routeProblems(type: MovementType, line: MovementLine): MovementLineProblem[] {
  const allowed = type.routes.some(
    (route) =>
      route.from.includes(line.from.locationType) && route.to.includes(line.to.locationType),
  );
  if (allowed) {
    return [];
  }
  return [
    { problem: 'route_not_allowed', value: `${line.from.locationType} to ${line.to.locationType}` },
  ];
}

function statusProblems(type: MovementType, line: MovementLine): MovementLineProblem[] {
  const problems: MovementLineProblem[] = [];
  if (!type.statuses.includes(line.from.status)) {
    problems.push({ problem: 'status_not_allowed', value: line.from.status });
  }
  const statusKept = line.from.status === line.to.status;
  if (type.status === 'changed' && statusKept) {
    problems.push({ problem: 'status_must_change', value: line.to.status });
  }
  if (type.status === 'kept' && !statusKept) {
    problems.push({
      problem: 'status_must_stay',
      value: `${line.from.status} to ${line.to.status}`,
    });
  }
  return problems;
}

function locationProblems(type: MovementType, line: MovementLine): MovementLineProblem[] {
  const locationKept = line.from.locationId === line.to.locationId;
  if (type.location === 'changed' && locationKept) {
    return [{ problem: 'location_must_change', value: line.to.locationId }];
  }
  if (type.location === 'kept' && !locationKept) {
    return [
      { problem: 'location_must_stay', value: `${line.from.locationId} to ${line.to.locationId}` },
    ];
  }
  return [];
}

function reasonProblems(type: MovementType, line: MovementLine): MovementLineProblem[] {
  if (type.reason === 'required' && line.reasonCode === null) {
    return [{ problem: 'reason_required', value: type.key }];
  }
  if (type.reason === 'none' && line.reasonCode !== null) {
    return [{ problem: 'reason_not_allowed', value: line.reasonCode }];
  }
  return [];
}

function sourceDocumentProblems(type: MovementType, line: MovementLine): MovementLineProblem[] {
  if (type.sourceDocument === 'required' && line.sourceDocumentType === null) {
    return [{ problem: 'source_document_required', value: type.key }];
  }
  if (type.sourceDocument === 'none' && line.sourceDocumentType !== null) {
    return [{ problem: 'source_document_not_allowed', value: line.sourceDocumentType }];
  }
  return [];
}

/** The rules the line breaks, all of them; empty when the movement type allows it. */
export function checkMovementLine(type: MovementType, line: MovementLine): MovementLineProblem[] {
  return [
    ...routeProblems(type, line),
    ...statusProblems(type, line),
    ...locationProblems(type, line),
    ...reasonProblems(type, line),
    ...sourceDocumentProblems(type, line),
  ];
}
