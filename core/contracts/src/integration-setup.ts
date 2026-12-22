import { z } from 'zod';
import { code, commandId, commandIdEnvelope } from './inventory-commands';
import { quantitySchema } from './inventory-read';
import { outboundRecordKinds } from './integration-records';
import { version } from './purchasing-read';
import { id, person } from './purchasing-refs';

export const integrationSetupPaths = {
  adapters: '/v1/integration/adapters',
  connections: '/v1/integration/connections',
  connection: '/v1/integration/connections/{connectionId}',
  connectionState: '/v1/integration/connections/{connectionId}/state',
  flow: '/v1/integration/connections/{connectionId}/flows/{flowKey}',
  test: '/v1/integration/connections/{connectionId}/test',
  unitMappings: '/v1/integration/connections/{connectionId}/unit-mappings',
} as const;

export const connectionStates = ['active', 'paused'] as const;
/** Paused keeps intake making deliveries that wait; off stops intake for the flow (design §11). */
export const flowStates = ['on', 'paused', 'off'] as const;
export const documentScopes = ['whole_document', 'per_line'] as const;
export const settingFieldKinds = ['text', 'choice'] as const;
export const connectionTestResults = ['ok', 'failed'] as const;

export const integrationLimits = {
  nameLength: 80,
  settingsMax: 20,
  settingValueLength: 500,
  retryWaitsMax: 5,
  retryWaitMinutesMax: 1440,
  sendsInParallelMax: 10,
  adapterTimeoutSecondsMin: 5,
  adapterTimeoutSecondsMax: 600,
  externalUnitCodeLength: 20,
  externalDecimalsMax: 6,
  unitMappingsMax: 500,
} as const;

export const integrationSetupMessages = {
  settingsTooMany: `A connection has at most ${integrationLimits.settingsMax} settings.`,
  unitRepeated: 'Each unit is mapped once.',
} as const;

/**
 * What an adapter can do. Each adapter's tests check its own list (ADR-0012 §7).
 * Design §13 names: documentScope is whole_document or per_line, lookupByReference is look_up,
 * returnsDocumentNumber is document_number, transferAsPurchaseOrder is transfer_as_order, dryRun is dry_run.
 */
export const adapterCapabilitiesSchema = z.object({
  documentScope: z.enum(documentScopes),
  lookupByReference: z.boolean(),
  /** False when the other system takes the document but sends no document number back. */
  returnsDocumentNumber: z.boolean(),
  reverses: z.boolean(),
  /** The other system holds a branch-to-branch transfer as a transfer purchase order (ADR-0012 amendment, point 4). */
  transferAsPurchaseOrder: z.boolean(),
  /** Can check and map a record without posting it. */
  dryRun: z.boolean(),
  flows: z.array(z.enum(outboundRecordKinds)),
});

/** One field of an adapter's settings form. The adapter's own schema checks the values on the server. */
export const adapterSettingFieldSchema = z.object({
  key: code,
  labelKey: z.string().min(1),
  hintKey: z.string().min(1).nullable(),
  kind: z.enum(settingFieldKinds),
  choices: z.array(code),
  required: z.boolean(),
});

export const adaptersSchema = z.object({
  rows: z.array(
    z.object({
      adapterKey: code,
      labelKey: z.string().min(1),
      capabilities: adapterCapabilitiesSchema,
      settingFields: z.array(adapterSettingFieldSchema),
    }),
  ),
});

const connectionName = z.string().trim().min(1).max(integrationLimits.nameLength);
const settings = z
  .record(code, z.string().max(integrationLimits.settingValueLength))
  .refine((value) => Object.keys(value).length <= integrationLimits.settingsMax, {
    message: integrationSetupMessages.settingsTooMany,
  });
const retryWaitsMinutes = z
  .array(z.number().int().min(1).max(integrationLimits.retryWaitMinutesMax))
  .min(1)
  .max(integrationLimits.retryWaitsMax);
const sendsInParallelMax = z.number().int().min(1).max(integrationLimits.sendsInParallelMax);
const adapterTimeoutSeconds = z
  .number()
  .int()
  .min(integrationLimits.adapterTimeoutSecondsMin)
  .max(integrationLimits.adapterTimeoutSecondsMax);

/** The branch comes from the session, never from the body. A new connection starts with every flow off. */
export const createConnectionSchema = z.object({
  ...commandIdEnvelope,
  name: connectionName,
  adapterKey: code,
  settings,
  sandbox: z.boolean(),
  retryWaitsMinutes: retryWaitsMinutes.default([5, 15, 60]),
  sendsInParallelMax: sendsInParallelMax.default(1),
  adapterTimeoutSeconds: adapterTimeoutSeconds.default(60),
});

export const editConnectionSchema = z.object({
  ...commandIdEnvelope,
  connectionId: id,
  version,
  name: connectionName,
  settings,
  sandbox: z.boolean(),
  retryWaitsMinutes,
  sendsInParallelMax,
  adapterTimeoutSeconds,
});

export const setConnectionStateSchema = z.object({
  ...commandIdEnvelope,
  connectionId: id,
  version,
  state: z.enum(connectionStates),
});

export const switchFlowSchema = z.object({
  ...commandIdEnvelope,
  connectionId: id,
  flowKey: z.enum(outboundRecordKinds),
  state: z.enum(flowStates),
});

export const connectionResultSchema = z.object({ commandId, connectionId: id, version });

export const connectionSchema = z.object({
  connectionId: id,
  version,
  name: z.string(),
  adapterKey: code,
  branch: z.object({ id, code: z.string() }),
  state: z.enum(connectionStates),
  sandbox: z.boolean(),
  settings: z.record(z.string(), z.string()),
  retryWaitsMinutes: z.array(z.number().int()),
  sendsInParallelMax: z.number().int(),
  adapterTimeoutSeconds: z.number().int(),
  /** The unit mapping set version in force. 0 when none was saved. */
  unitMappingsVersion: z.number().int().min(0),
  flows: z.array(
    z.object({
      flowKey: z.enum(outboundRecordKinds),
      state: z.enum(flowStates),
      /** Only events posted after this instant are sent. Null while the flow has never been on. */
      switchedOnAt: z.iso.datetime().nullable(),
    }),
  ),
});
export const connectionsSchema = z.object({ rows: z.array(connectionSchema) });

/** A test sends nothing that the other system keeps. It is not stored. */
export const connectionTestSchema = z.object({
  testedAt: z.iso.datetime(),
  steps: z
    .array(
      z.object({
        key: code,
        result: z.enum(connectionTestResults),
        message: z.string().nullable(),
      }),
    )
    .min(1),
});

/** The other system's code and decimals for one loomtiq unit. Outward quantities are never rounded (ADR-0012 amendment). */
export const unitMappingRowSchema = z.object({
  unit: quantitySchema.shape.unit,
  externalUnitCode: z.string().trim().min(1).max(integrationLimits.externalUnitCodeLength),
  decimals: z.number().int().min(0).max(integrationLimits.externalDecimalsMax),
});

/** Saving replaces the whole set with a new version; older versions stay as they were. */
export const saveUnitMappingsSchema = z.object({
  ...commandIdEnvelope,
  connectionId: id,
  /** The version the person edited. 0 when none was saved yet. */
  basedOnVersion: z.number().int().min(0),
  rows: z
    .array(unitMappingRowSchema)
    .max(integrationLimits.unitMappingsMax)
    .refine((rows) => new Set(rows.map((row) => row.unit)).size === rows.length, {
      message: integrationSetupMessages.unitRepeated,
    }),
});

export const unitMappingsSchema = z.object({
  connectionId: id,
  version: z.number().int().min(0),
  /** The owner shown on screen: the person who saved this version (Q14). */
  savedBy: person.nullable(),
  savedAt: z.iso.datetime().nullable(),
  rows: z.array(unitMappingRowSchema),
});

export const integrationSetupErrors = {
  adapterUnknown: { code: 'adapter_unknown', message: 'No adapter with this key is installed.' },
  settingsInvalid: {
    code: 'adapter_settings_invalid',
    message: "This setting does not fit the adapter's form.",
  },
  branchHasConnection: {
    code: 'branch_has_connection',
    message: 'This branch already has a connection.',
  },
  connectionNameTaken: {
    code: 'connection_name_taken',
    message: 'Another connection has this name.',
  },
  connectionNotFound: {
    code: 'connection_not_found',
    message: 'This connection does not exist here.',
  },
  connectionChanged: {
    code: 'connection_changed',
    message: 'Someone changed this connection after you opened it. Reload and try again.',
  },
  flowNotSupported: {
    code: 'flow_not_supported',
    message: 'This adapter cannot send this kind of document.',
  },
  unitUnknown: { code: 'unit_unknown', message: 'This unit is not in the unit list.' },
  unitMappingsChanged: {
    code: 'unit_mappings_changed',
    message: 'Someone saved these unit mappings after you opened them. Reload and try again.',
  },
} as const;

export type CreateConnectionInput = z.infer<typeof createConnectionSchema>;
export type EditConnectionInput = z.infer<typeof editConnectionSchema>;
export type SetConnectionStateInput = z.infer<typeof setConnectionStateSchema>;
export type SwitchFlowInput = z.infer<typeof switchFlowSchema>;
export type Connection = z.infer<typeof connectionSchema>;
export type ConnectionTest = z.infer<typeof connectionTestSchema>;
export type AdapterCapabilities = z.infer<typeof adapterCapabilitiesSchema>;
export type AdapterSettingField = z.infer<typeof adapterSettingFieldSchema>;
export type SaveUnitMappingsInput = z.infer<typeof saveUnitMappingsSchema>;
export type UnitMappings = z.infer<typeof unitMappingsSchema>;
