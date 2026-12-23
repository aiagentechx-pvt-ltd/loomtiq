import type {
  CancelDispatchInput,
  CancelDispatchResult,
  CreateDispatchInput,
  DispatchGateOutResult,
  DispatchList,
  DispatchListQuery,
  DispatchResult,
  DispatchSheet,
  RecordDispatchGateOutInput,
} from '@loomtiq/contracts';
import type { WriteFailureBody } from '@loomtiq/write/envelope';

export type DispatchStatus = NonNullable<DispatchListQuery['status']>;

export type ShippingWriteResult<Result> =
  { ok: true; result: Result } | { ok: false; failure: WriteFailureBody };

/** The shipping screens talk to this port. The HTTP client and the sample store both fit. */
export interface ShippingApi {
  createDispatch(command: CreateDispatchInput): Promise<ShippingWriteResult<DispatchResult>>;
  /** Newest first. No status means every dispatch. */
  dispatches(status?: DispatchStatus): Promise<DispatchList>;
  /** Null when the branch has no dispatch with this id. */
  dispatch(dispatchId: string): Promise<DispatchSheet | null>;
  /** Null when no dispatch has this pass code, pass number or dispatch number. */
  lookupDispatch(code: string): Promise<DispatchSheet | null>;
  gateOut(command: RecordDispatchGateOutInput): Promise<ShippingWriteResult<DispatchGateOutResult>>;
  /** Only a ready dispatch can be cancelled. */
  cancelDispatch(command: CancelDispatchInput): Promise<ShippingWriteResult<CancelDispatchResult>>;
}
