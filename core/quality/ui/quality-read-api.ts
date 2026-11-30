
/** The inspector worklist talks to this port. The HTTP client and the sample store both fit. */
export interface QualityReadApi {
  worklist(query: WorklistQuery): Promise<WorklistPage>;
}
