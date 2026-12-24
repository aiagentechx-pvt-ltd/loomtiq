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
export type { IntegrationPorts, LoomtiqUnit, MasterIds, OutboxEvent } from './application/ports';
export { moduleName, permissions, postgresSchema } from './domain';
export { integration } from './infra';
