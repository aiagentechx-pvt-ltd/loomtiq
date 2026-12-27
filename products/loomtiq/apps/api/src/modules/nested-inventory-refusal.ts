import { httpWriteFailure, InventoryRefusal, type InventoryRefusalCode } from '@loomtiq/inventory';
import { WriteError, type WriteFailureBody } from '@loomtiq/write';

/** A coded refusal of inventory inside another module's command, with the status and the body of inventory's own route. */
class NestedInventoryRefusal extends WriteError {
  override readonly status: number;
  /** Production reads it to tell a hold that was let go from a refusal (#1852). */
  readonly refusalCode: InventoryRefusalCode;
  private readonly body: WriteFailureBody;

  constructor(refused: InventoryRefusal) {
    super(refused.code, refused.message, { fields: refused.fields, cause: refused });
    this.name = 'NestedInventoryRefusal';
    this.refusalCode = refused.refusalCode;
    const { status, body } = httpWriteFailure(refused);
    this.status = status;
    this.body = body;
  }

  override toBody(): WriteFailureBody {
    return this.body;
  }
}

/**
 * Only inventory's own filter turns the code of an `InventoryRefusal` into the answer. Without this,
 * another module's route answers a plain `WRITE-001`. Every other error passes unchanged, and each
 * is rethrown, so the outer command rolls back (R17).
 */
export function rethrowWithInventoryCode(error: unknown): never {
  throw error instanceof InventoryRefusal ? new NestedInventoryRefusal(error) : error;
}
