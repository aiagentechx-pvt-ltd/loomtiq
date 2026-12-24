/** Data that stops a record from being built. Its message is the reason a person reads in the error queue. */
export class OutboundRecordProblem extends Error {
  override readonly name = 'OutboundRecordProblem';
}
