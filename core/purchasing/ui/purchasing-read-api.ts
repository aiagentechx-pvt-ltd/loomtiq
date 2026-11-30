
/** The inbound board talks to this port. The HTTP client and the sample store both fit. */
export interface PurchasingReadApi {
  inboundBoard(query: InboundBoardQuery): Promise<InboundBoardPage>;
}
