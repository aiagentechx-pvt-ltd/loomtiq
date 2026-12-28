export { GateModule, type GateModuleOptions } from './api';
export { findGateArrivals, type GateArrival } from './application/arrivals';
export { recordGateInCommand, type GateCommandOptions } from './application/gate-in';
export { recordGateOutCommand } from './application/gate-out';
export type { ExpectedReceiptRecord, GatePorts, VehicleArrival } from './application/ports';
export {
  findGateVisitsOfReceipts,
  type GateVisitOfReceipt,
} from './application/visits-of-receipts';
export { moduleName, postgresSchema } from './domain';
export { gateVisitEdit, gateVisitSave, gateVisitView, permissions } from './domain/permissions';
export { gate } from './infra';
export {
  gatePackTopics,
  gateStopReasonsPackSchema,
  type GateStopReasonEntry,
} from './pack/stop-reasons-topic';
