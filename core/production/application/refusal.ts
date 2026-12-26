import {
  allocationErrors,
  documentNumberErrors,
  productionFloorErrors,
  productionOrderErrors,
  qualityStockKeyErrors,
  recipeErrors,
  shelfLifeErrors,
} from '@loomtiq/contracts';
import {
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
  type FieldError,
  type WriteFailureBody,
} from '@loomtiq/write';

/** A fault in how the host is set up, which no request can cause or avoid. */
const setupErrors = {
  portNotWired: {
    code: 'port_not_wired',
    message: 'This part of production is not set up on this server. Ask the administrator.',
  },
} as const;

export type ProductionError =
  | (typeof recipeErrors)[keyof typeof recipeErrors]
  | (typeof productionOrderErrors)[keyof typeof productionOrderErrors]
  | (typeof productionFloorErrors)[keyof typeof productionFloorErrors]
  | typeof documentNumberErrors.numberTaken
  | typeof qualityStockKeyErrors.underInspection
  | typeof shelfLifeErrors.stockExpired
  | (typeof setupErrors)[keyof typeof setupErrors];

/** The status each refusal travels with. The body carries the production code, not this one. */
const STATUS_CODE: Record<ProductionError['code'], WriteErrorCode> = {
  recipe_not_found: WriteErrorCode.notFound,
  recipe_already_exists: WriteErrorCode.conflict,
  recipe_version_not_found: WriteErrorCode.notFound,
  recipe_item_inactive: WriteErrorCode.invalid,
  recipe_main_output_mismatch: WriteErrorCode.invalid,
  recipe_line_unit_mismatch: WriteErrorCode.invalid,
  recipe_version_not_draft: WriteErrorCode.conflict,
  recipe_version_not_published: WriteErrorCode.conflict,
  recipe_publisher_is_author: WriteErrorCode.invalid,
  order_not_found: WriteErrorCode.notFound,
  order_not_draft: WriteErrorCode.conflict,
  order_step_not_allowed: WriteErrorCode.conflict,
  order_item_inactive: WriteErrorCode.invalid,
  order_place_not_production: WriteErrorCode.invalid,
  order_recipe_version_not_usable: WriteErrorCode.invalid,
  order_packed_recipe_missing: WriteErrorCode.invalid,
  order_packed_recipe_unrelated: WriteErrorCode.invalid,
  order_quantity_unit_mismatch: WriteErrorCode.invalid,
  order_output_repeated: WriteErrorCode.invalid,
  order_residue_does_not_fit: WriteErrorCode.invalid,
  order_needed_by_passed: WriteErrorCode.invalid,
  order_already_started: WriteErrorCode.conflict,
  order_main_output_not_reported: WriteErrorCode.conflict,
  order_output_not_settled: WriteErrorCode.conflict,
  order_line_not_found: WriteErrorCode.notFound,
  order_line_finished: WriteErrorCode.conflict,
  order_line_stock_mismatch: WriteErrorCode.invalid,
  order_stock_held: WriteErrorCode.conflict,
  stock_expired: WriteErrorCode.invalid,
  order_line_above_limit: WriteErrorCode.conflict,
  order_line_below_limit: WriteErrorCode.conflict,
  order_deviation_accepted_by_self: WriteErrorCode.invalid,
  order_line_limits_reversed: WriteErrorCode.invalid,
  order_extra_reason_unknown: WriteErrorCode.invalid,
  order_output_mismatch: WriteErrorCode.invalid,
  order_leftover_too_much: WriteErrorCode.conflict,
  order_leftover_unit_mismatch: WriteErrorCode.invalid,
  order_posting_mismatch: WriteErrorCode.invalid,
  order_output_under_inspection: WriteErrorCode.conflict,
  number_taken: WriteErrorCode.conflict,
  stock_key_under_inspection: WriteErrorCode.invalid,
  port_not_wired: WriteErrorCode.conflict,
};

/**
 * A coded production refusal. It is a `WriteError`, so every host filter gives it its status, and
 * its body carries the contract code and message instead of the generic ones.
 */
export class ProductionRefusal extends WriteError {
  constructor(
    private readonly refusal: ProductionError,
    field: string,
    value: string,
  ) {
    const code = STATUS_CODE[refusal.code];
    super(code, writeErrorMessage(code), {
      fields: [{ field, message: `${refusal.message} (${value})` }],
    });
    this.name = 'ProductionRefusal';
  }

  override toBody(): WriteFailureBody {
    return { ...super.toBody(), code: this.refusal.code, message: this.refusal.message };
  }
}

/** A refusal of another module, shown at the fields of this request that caused it. Its code, its status and its words stay. */
export class RefusalAtFields extends WriteError {
  /** A module may give a refusal another status than its code has. */
  override readonly status: number;

  constructor(
    private readonly refused: WriteError,
    fields: readonly FieldError[],
  ) {
    super(refused.code, refused.message, { fields, cause: refused });
    this.status = refused.status;
    this.name = 'RefusalAtFields';
  }

  override toBody(): WriteFailureBody {
    const { code, message } = this.refused.toBody();
    return { ...super.toBody(), code, message };
  }
}

/** Throws what another module threw. The fields it refused get the names they have in this request. */
export function showRefusalAt(error: unknown, requestField: (field: string) => string): never {
  if (!(error instanceof WriteError) || error.fields === undefined) {
    throw error;
  }
  const fields = error.fields.map(({ field, message }) => ({
    field: requestField(field),
    message,
  }));
  throw new RefusalAtFields(error, fields);
}

/** A refusal that the contract has no code for: the field, and why. */
export function refuseField(field: string, message: string): never {
  throw new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
    fields: [{ field, message }],
  });
}

/** The port, or a refusal that names it. */
export function requirePort<Port>(port: Port | undefined, name: string): Port {
  if (port === undefined) {
    throw new ProductionRefusal(setupErrors.portNotWired, 'port', name);
  }
  return port;
}

/** Somebody else changed what this command had read. The person is asked to send it again. */
export function changedMeanwhile(): WriteError {
  const code = WriteErrorCode.retryableConflict;
  return new WriteError(code, writeErrorMessage(code));
}

/**
 * Throws what inventory threw when it ended the request of an order. A store may let a hold go
 * without the lock on the request, so inventory can find a hold that is no longer open. Nothing is
 * wrong then, and the person is asked to send the command again.
 */
export function retryWhenHoldWasReleased(error: unknown): never {
  const isHoldReleased =
    error instanceof WriteError &&
    'refusalCode' in error &&
    error.refusalCode === allocationErrors.reservationNotOpen.code;
  throw isHoldReleased ? changedMeanwhile() : error;
}

/** Somebody saved the record since it was read. */
export function versionConflict(current: {
  readonly version: number;
  readonly updatedByName: string;
  readonly updatedAt: Date;
}): WriteError {
  return new WriteError(WriteErrorCode.conflict, writeErrorMessage(WriteErrorCode.conflict), {
    conflict: {
      version: current.version,
      changedBy: { type: 'user', displayName: current.updatedByName },
      changedAt: current.updatedAt.toISOString(),
      server: null,
    },
  });
}
