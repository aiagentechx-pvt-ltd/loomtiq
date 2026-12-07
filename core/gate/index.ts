export { GateModule, type GateModuleOptions } from './api';
export { findGateArrivals, type GateArrival } from './application/arrivals';
export { recordGateInCommand, type GateCommandOptions } from './application/gate-in';
export type { ExpectedReceiptRecord, GatePorts } from './application/ports';
export { moduleName, postgresSchema } from './domain';
export { gateVisitEdit, gateVisitSave, gateVisitView, permissions } from './domain/permissions';
export { gate } from './infra';
