import type {
  AllocateCommand,
  AllocateResult,
  AllocationBoardPage,
  AllocationBoardQuery,
  AllocationBoardSummary,
  AllocationBoardSummaryQuery,
  AllocationHoldPage,
  AllocationHoldQuery,
  AllocationProposal,
  AllocationProposalQuery,
  DocumentHistoryPage,
  IssueAgainstRequestCommand,
  IssueAgainstRequestResult,
  MaterialRequest,
  MaterialRequestListQuery,
  MaterialRequestPage,
  RaiseMaterialRequestCommand,
  RaiseMaterialRequestResult,
  ReleaseReservationsCommand,
  ReleaseReservationsResult,
  RequestableItemPage,
  RequestableItemQuery,
  RequestReservations,
} from '@loomtiq/contracts';

/** The allocation board and the issue screens talk to this port. The HTTP client and the sample store both fit. */
export interface MaterialRequestApi {
  requests(query: MaterialRequestListQuery): Promise<MaterialRequestPage>;
  /** Resolves to null when no request has this id. */
  request(materialRequestId: string): Promise<MaterialRequest | null>;
  reservations(materialRequestId: string): Promise<RequestReservations>;
  board(query: AllocationBoardQuery): Promise<AllocationBoardPage>;
  boardSummary(window: AllocationBoardSummaryQuery['window']): Promise<AllocationBoardSummary>;
  holds(query: AllocationHoldQuery): Promise<AllocationHoldPage>;
  proposal(query: AllocationProposalQuery): Promise<AllocationProposal>;
  allocate(command: AllocateCommand): Promise<AllocateResult>;
  release(command: ReleaseReservationsCommand): Promise<ReleaseReservationsResult>;
  issue(command: IssueAgainstRequestCommand): Promise<IssueAgainstRequestResult>;
  raise(command: RaiseMaterialRequestCommand): Promise<RaiseMaterialRequestResult>;
  /** The active items a request line may ask for, with the unit each is entered in. */
  requestableItems(query: RequestableItemQuery): Promise<RequestableItemPage>;
  /** One page of the request's changes, newest first. */
  history(materialRequestId: string, pageToken?: string): Promise<DocumentHistoryPage>;
}

/** The two calls the raise screen makes. */
export type RaiseApi = Pick<MaterialRequestApi, 'raise' | 'requestableItems'>;
