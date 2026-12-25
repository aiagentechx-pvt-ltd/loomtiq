import { recipeErrors } from '@loomtiq/contracts';
import {
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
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
  (typeof recipeErrors)[keyof typeof recipeErrors] | (typeof setupErrors)[keyof typeof setupErrors];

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

/** The port, or a refusal that names it. */
export function requirePort<Port>(port: Port | undefined, name: string): Port {
  if (port === undefined) {
    throw new ProductionRefusal(setupErrors.portNotWired, 'port', name);
  }
  return port;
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
