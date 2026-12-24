export { IntegrationModule, type IntegrationModuleOptions } from './api';
export type {
  AdapterReference,
  AdapterTarget,
  IntegrationAdapter,
  FindResult,
  OutboundDocument,
  SendResult,
  SettingProblem,
} from './application/adapter-port';
export { entryDecimalsLimits, type EntryDecimalsLimit } from './application/entry-decimals';
export type { IntegrationPorts, LoomtiqUnit, OutboxEvent } from './application/ports';
export type { MasterIds } from './domain/master-ids';
export { moduleName, permissions, postgresSchema } from './domain';
export { integration } from './infra';
