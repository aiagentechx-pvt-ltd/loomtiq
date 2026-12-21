export { ShippingModule } from './api';
export { createDispatchCommand, type CreateDispatchOptions } from './application/create-dispatch';
export { recordDispatchGateOutCommand } from './application/dispatch-gate-out';
export { ShippingRefusal } from './application/refusal';
export type {
  CrossModuleCall,
  HandlingUnitFacts,
  ShippingPorts,
  StockLineFacts,
  UnitContentFacts,
  UnitPlaceFacts,
} from './application/ports';
export { moduleName, postgresSchema } from './domain';
export { dispatchSave, dispatchView, gateOutSave, permissions } from './domain/permissions';
export { dispatch, dispatchLine, shipping } from './infra';
