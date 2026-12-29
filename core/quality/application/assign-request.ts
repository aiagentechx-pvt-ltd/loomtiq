import {
  assignInspectionRequestSchema,
  inspectionAssignmentErrors,
  inspectionRequestResultSchema,
  type AssignInspectionRequestInput,
  type InspectionRequestResult,
} from '@loomtiq/contracts';
import { AuthError, AuthErrorCode, permissionKey } from '@loomtiq/auth';
import {
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
  type CommandDefinition,
  type CommandSession,
  type WriteFailureBody,
} from '@loomtiq/write';
import { requestAssign } from '../domain/permissions';
import {
  assignRequest,
  lockRequestToAssign,
  type RequestToAssign,
} from '../infra/request-repository';
import type { QualityPorts } from './ports';

const CLOSED_STATES = new Set(['decided', 'cancelled']);

type AssignmentError = (typeof inspectionAssignmentErrors)[keyof typeof inspectionAssignmentErrors];

/** A refusal that carries the assignment contract's code. */
class AssignmentRefusal extends WriteError {
  constructor(
    private readonly error: AssignmentError,
    field: string,
  ) {
    super(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
      fields: [{ field, message: error.message }],
    });
    this.name = 'AssignmentRefusal';
  }

  override toBody(): WriteFailureBody {
    return { ...super.toBody(), code: this.error.code, message: this.error.message };
  }
}

export interface AssignRequestFactoryInput {
  /** The principal's active branch, never a body field. */
  readonly branchId: string;
  readonly ports: Pick<QualityPorts, 'lookupPeople'>;
}

function staleVersion(): WriteError {
  return new WriteError(WriteErrorCode.conflict, writeErrorMessage(WriteErrorCode.conflict));
}

async function refuseUnknownPerson(
  session: CommandSession<AssignInspectionRequestInput>,
  factory: AssignRequestFactoryInput,
): Promise<void> {
  const { assigneeId } = session.input;
  if (assigneeId === null) {
    return;
  }
  const people = await factory.ports.lookupPeople?.(session.tx, factory.branchId, [assigneeId]);
  if (people?.has(assigneeId)) {
    return;
  }
  throw new AssignmentRefusal(inspectionAssignmentErrors.notAssignable, 'assigneeId');
}

async function lockAssignable(
  session: CommandSession<AssignInspectionRequestInput>,
  branchId: string,
): Promise<RequestToAssign> {
  if (!session.scope.branchIds.includes(branchId)) {
    throw new AuthError(AuthErrorCode.outsideScope, 'The branch is outside your scope.');
  }
  const request = await lockRequestToAssign(session.tx, session.input.requestId);
  if (request === null || request.branchId !== branchId) {
    throw new WriteError(WriteErrorCode.notFound, writeErrorMessage(WriteErrorCode.notFound));
  }
  if (request.version !== session.input.expectedVersion) {
    throw staleVersion();
  }
  if (CLOSED_STATES.has(request.state)) {
    throw new AssignmentRefusal(inspectionAssignmentErrors.requestClosed, 'requestId');
  }
  return request;
}

async function storeAssignment(
  session: CommandSession<AssignInspectionRequestInput>,
  request: RequestToAssign,
): Promise<InspectionRequestResult> {
  const version = request.version + 1;
  const saved = await assignRequest(session.tx, request, {
    assigneeId: session.input.assigneeId,
    stamp: { ...session.stamp, version },
  });
  if (!saved) {
    throw staleVersion();
  }
  return {
    commandId: session.input.commandId,
    requestId: request.id,
    version,
    state: inspectionRequestResultSchema.shape.state.parse(request.state),
  };
}

/** Gives an open request to a person, moves it, or clears it. */
export function assignInspectionRequestCommand(
  factory: AssignRequestFactoryInput,
): CommandDefinition<AssignInspectionRequestInput, InspectionRequestResult> {
  return {
    module: 'quality',
    name: 'assign_inspection_request',
    permission: { kind: 'catalogue', key: permissionKey(requestAssign) },
    schema: assignInspectionRequestSchema,
    commandId: (input) => input.commandId,
    resultSchema: inspectionRequestResultSchema,
    handle: async (session) => {
      const request = await lockAssignable(session, factory.branchId);
      await refuseUnknownPerson(session, factory);
      const result = await storeAssignment(session, request);
      return {
        result,
        auditedRows: [
          {
            entity: 'inspection_request',
            entityId: request.id,
            action: 'update',
            branchId: factory.branchId,
            fields: [
              {
                field: 'assignee_id',
                before: request.assigneeId,
                after: session.input.assigneeId,
              },
            ],
          },
        ],
      };
    },
  };
}
