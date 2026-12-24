import {
  inspectionErrors,
  startInspectionResultSchema,
  startInspectionSchema,
  type InspectionStandard,
  type StartInspectionInput,
  type StartInspectionResult,
} from '@loomtiq/contracts';
import { AuthError, AuthErrorCode, permissionKey } from '@loomtiq/auth';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import {
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
  type AuditedRow,
  type CommandDefinition,
  type CommandSession,
} from '@loomtiq/write';
import { canonicalParams } from '../domain/scoring/canonical-params';
import type { ScoringMethod, ScoringParameters } from '../domain/scoring/method';
import { UnknownScoringMethodError } from '../domain/scoring/registry';
import { inspectionSave } from '../domain/permissions';
import {
  findInspectionOfRequest,
  insertInspection,
  type NewInspectionUnit,
} from '../infra/inspection-repository';
import { lockRequestToStart, startRequest, type RequestToStart } from '../infra/request-repository';
import { findStockKeysOfRequest } from '../infra/request-stock-key-repository';
import type { QualityPorts } from './ports';

const STARTABLE_STATE = 'ready';
const STARTED_STATE = 'in_progress';
const FIRST_POSITION = 1;

export interface StartInspectionFactoryInput {
  /** The principal's active branch, never a body field. */
  readonly branchId: string;
  readonly ports: Pick<QualityPorts, 'standards' | 'scoringMethods' | 'tenantLimits'>;
}

type WiredPorts = {
  readonly standards: NonNullable<QualityPorts['standards']>;
  readonly scoringMethods: NonNullable<QualityPorts['scoringMethods']>;
};
type ChosenStandard = ReturnType<WiredPorts['standards']>[number];

function staleVersion(): WriteError {
  return new WriteError(WriteErrorCode.conflict, writeErrorMessage(WriteErrorCode.conflict));
}

/** The refusal of one field, with the contract's words for it. */
function refusalOf(field: string, message: string): WriteError {
  const fields = [{ field, message }];
  return new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
    fields,
  });
}

function loadStartable(
  found: RequestToStart | null,
  input: StartInspectionInput,
  branchId: string,
): RequestToStart {
  if (!found || found.branchId !== branchId) {
    throw new WriteError(WriteErrorCode.notFound, writeErrorMessage(WriteErrorCode.notFound));
  }
  if (found.version !== input.expectedRequestVersion) {
    throw staleVersion();
  }
  if (found.state !== STARTABLE_STATE) {
    throw refusalOf('requestId', inspectionErrors.requestNotReady.message);
  }
  return found;
}

/** A missing port is the host's wiring mistake, not the user's. */
function wiredPorts(ports: StartInspectionFactoryInput['ports']): WiredPorts {
  const { standards, scoringMethods } = ports;
  if (!standards) {
    throw new Error(
      'Starting an inspection needs the standards port, and the host did not wire it.',
    );
  }
  if (!scoringMethods) {
    throw new Error(
      'Starting an inspection needs the scoringMethods port, and the host did not wire it.',
    );
  }
  return { standards, scoringMethods };
}

/** The standard the inspector chose, and the registered method that scores it. */
function chooseStandard(
  { standards, scoringMethods }: WiredPorts,
  standardCode: string,
): { chosen: ChosenStandard; method: ScoringMethod } {
  const chosen = standards().find((entry) => entry.standard.code === standardCode);
  if (!chosen) {
    throw refusalOf('standardCode', inspectionErrors.unknownStandard.message);
  }
  try {
    return { chosen, method: scoringMethods.get(chosen.standard.scoringMethodKey) };
  } catch (error) {
    if (error instanceof UnknownScoringMethodError) {
      throw refusalOf('standardCode', inspectionErrors.unknownScoringMethod.message);
    }
    throw error;
  }
}

/**
 * The pack's parameters with the tenant's own limits in place. They are checked again here: a new
 * pack version may no longer fit limits that were right when they were saved.
 */
async function parametersToStart(
  { tx, auth, stamp }: CommandSession<StartInspectionInput>,
  { branchId, ports }: StartInspectionFactoryInput,
  { chosen, method }: { chosen: ChosenStandard; method: ScoringMethod },
): Promise<ScoringParameters> {
  const { parameters, standard } = chosen;
  const { settableLimits } = method;
  if (!ports.tenantLimits || !settableLimits) {
    return parameters;
  }
  const limits = await ports.tenantLimits(tx, {
    tenantId: auth.tenantId,
    branchId,
    standardCode: standard.code,
    at: stamp.at,
  });
  const problems = settableLimits.problemsWith(parameters, limits);
  if (problems.length > 0) {
    const details = problems.map((problem) => `${problem.limitCode}: ${problem.message}`);
    throw refusalOf(
      'standardCode',
      `${inspectionErrors.limitsDoNotFit.message} ${details.join(' ')}`,
    );
  }
  return settableLimits.apply(parameters, limits);
}

/** One unit per stock key row; a request with a single stock key has one unit named by the lot code. Ordered by label. */
async function unitsOf(tx: AppDatabase, request: RequestToStart): Promise<NewInspectionUnit[]> {
  const keys = await findStockKeysOfRequest(tx, request.id);
  const unlabelled =
    keys.length > 0
      ? keys.map((key) => ({
          stockKeyId: key.stockKeyId,
          label: key.handlingUnitCode,
          quantityValue: key.quantityValue,
          quantityUnit: key.quantityUnit,
        }))
      : singleKeyUnit(request);
  return [...unlabelled]
    .sort((first, second) => first.label.localeCompare(second.label))
    .map((unit, index) => ({ ...unit, id: uuidv7(), position: FIRST_POSITION + index }));
}

function singleKeyUnit(request: RequestToStart) {
  if (request.stockKeyId === null) {
    return [];
  }
  return [
    {
      stockKeyId: request.stockKeyId,
      label: request.lotCode,
      quantityValue: request.lotValue,
      quantityUnit: request.lotUnit,
    },
  ];
}

function auditedStart(input: {
  branchId: string;
  inspectionId: string;
  request: RequestToStart;
  standard: InspectionStandard;
  unitCount: number;
}): readonly AuditedRow[] {
  const { branchId, inspectionId, request, standard, unitCount } = input;
  return [
    {
      entity: 'inspection',
      entityId: inspectionId,
      action: 'insert',
      branchId,
      fields: [
        { field: 'request_id', after: request.id },
        { field: 'standard_code', after: standard.code },
        { field: 'unit_count', after: String(unitCount) },
      ],
    },
    {
      entity: 'inspection_request',
      entityId: request.id,
      action: 'update',
      branchId,
      fields: [{ field: 'state', before: request.state, after: STARTED_STATE }],
    },
  ];
}

/** Stores the inspection and its units and moves the request on; returns the new inspection's id. */
async function storeStart(
  session: CommandSession<StartInspectionInput>,
  start: {
    request: RequestToStart;
    chosen: { standard: InspectionStandard; parameters: ScoringParameters; method: ScoringMethod };
    units: readonly NewInspectionUnit[];
  },
): Promise<string> {
  const { tx, stamp, actor } = session;
  const { request, units } = start;
  const { standard, parameters, method } = start.chosen;
  const inspectionId = uuidv7();
  await insertInspection(tx, stamp, {
    inspection: {
      id: inspectionId,
      branchId: request.branchId,
      requestId: request.id,
      standardCode: standard.code,
      standardVersion: standard.version,
      packVersion: standard.packVersion,
      methodKey: method.key,
      methodVersion: method.version,
      minimumUnits: standard.minimumUnits,
      paramsSnapshot: canonicalParams(parameters),
      startedByName: actor.label,
    },
    units,
  });
  if (!(await startRequest(tx, request, { ...stamp, version: request.version + 1 }))) {
    throw staleVersion();
  }
  return inspectionId;
}

export function startInspectionCommand(
  factory: StartInspectionFactoryInput,
): CommandDefinition<StartInspectionInput, StartInspectionResult> {
  return {
    module: 'quality',
    name: 'start_inspection',
    permission: { kind: 'catalogue', key: permissionKey(inspectionSave) },
    schema: startInspectionSchema,
    commandId: (input) => input.commandId,
    resultSchema: startInspectionResultSchema,
    handle: async (session) => {
      const { input, tx, scope } = session;
      if (!scope.branchIds.includes(factory.branchId)) {
        throw new AuthError(AuthErrorCode.outsideScope, 'The branch is outside your scope.');
      }
      const ports = wiredPorts(factory.ports);
      const request = loadStartable(
        await lockRequestToStart(tx, input.requestId),
        input,
        factory.branchId,
      );
      if (await findInspectionOfRequest(tx, request.id)) {
        throw refusalOf('requestId', inspectionErrors.alreadyStarted.message);
      }
      const { chosen, method } = chooseStandard(ports, input.standardCode);
      const units = await unitsOf(tx, request);
      if (units.length === 0) {
        throw refusalOf('requestId', inspectionErrors.noUnits.message);
      }
      const parameters = await parametersToStart(session, factory, { chosen, method });
      const inspectionId = await storeStart(session, {
        request,
        chosen: { standard: chosen.standard, parameters, method },
        units,
      });
      return {
        result: {
          commandId: input.commandId,
          requestId: request.id,
          inspectionId,
          version: request.version + 1,
          state: STARTED_STATE,
        },
        auditedRows: auditedStart({
          branchId: factory.branchId,
          inspectionId,
          request,
          standard: chosen.standard,
          unitCount: units.length,
        }),
      };
    },
  };
}
