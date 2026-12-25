import {
  createInspectionRequestSchema,
  inspectionRequestResultSchema,
  receiveCommandSchema,
  receiveResultSchema,
  type CreateInspectionRequestInput,
  type ReceiveCommand,
  type ReceiveResult,
} from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import type { CommandDefinition } from '@loomtiq/write';
import type { CrossModuleCall, PurchasingPorts } from '../../index';

type Landing = Pick<ReceiveResult['lines'][number], 'status' | 'statusReason'>;
const available: Landing = { status: 'available', statusReason: null };
export const awaitingQc: Landing = { status: 'quality_hold', statusReason: 'awaiting_qc' };

/** Stands in for inventory and quality: real nested commands over fixture handlers. */
export class FakeInventory {
  readonly receiveCalls: ReceiveCommand[] = [];
  readonly requestCalls: CreateInspectionRequestInput[] = [];
  readonly results: ReceiveResult[] = [];
  readonly requestStates: string[] = [];
  landing: (index: number) => Landing = () => available;
  failReceive = false;
  failRequest = false;

  private readonly receive: CommandDefinition<ReceiveCommand, ReceiveResult> = {
    module: 'fixture',
    name: 'receive',
    permission: { kind: 'authenticated' },
    schema: receiveCommandSchema,
    commandId: (input) => input.commandId,
    resultSchema: receiveResultSchema,
    handle: async ({ input }) => {
      if (this.failReceive) {
        throw new Error('the receive port failed');
      }
      const movementId = uuidv7();
      return {
        result: {
          commandId: input.commandId,
          movementId,
          lineIds: input.lines.map(() => uuidv7()),
          lines: input.lines.map((line, index) => ({
            lineId: uuidv7(),
            itemId: line.itemId,
            variantId: null,
            toStockKeyId: uuidv7(),
            ...(line.holdForInspection ? awaitingQc : this.landing(index)),
          })),
          shortLifeWarnings: [],
        },
        auditedRows: [
          {
            entity: 'fixture_movement',
            entityId: movementId,
            action: 'insert',
            branchId: null,
            fields: [],
          },
        ],
      };
    },
  };

  private readonly request: CommandDefinition<
    CreateInspectionRequestInput,
    ReturnType<typeof inspectionRequestResultSchema.parse>
  > = {
    module: 'fixture',
    name: 'request',
    permission: { kind: 'authenticated' },
    schema: createInspectionRequestSchema,
    commandId: (input) => input.commandId,
    resultSchema: inspectionRequestResultSchema,
    handle: async ({ input }) => {
      if (this.failRequest) {
        throw new Error('the request port failed');
      }
      const requestId = uuidv7();
      return {
        result: { commandId: input.commandId, requestId, version: 1, state: 'ready' },
        auditedRows: [
          {
            entity: 'fixture_request',
            entityId: requestId,
            action: 'insert',
            branchId: null,
            fields: [],
          },
        ],
      };
    },
  };

  /** The handling units, with their parents, that the receive calls sent, in sent order. */
  get handlingUnitsSent() {
    return this.receiveCalls.flatMap(({ lines }) =>
      lines.flatMap(({ handlingUnit }) => (handlingUnit ? [handlingUnit] : [])),
    );
  }

  ports(): Pick<PurchasingPorts, 'receiveStock' | 'createInspectionRequest'> {
    return {
      receiveStock: async (call: CrossModuleCall<ReceiveCommand>) => {
        this.receiveCalls.push(call.command);
        const result = await call.executeNested(this.receive, call.command);
        this.results.push(result);
        return result;
      },
      createInspectionRequest: async (call: CrossModuleCall<CreateInspectionRequestInput>) => {
        this.requestCalls.push(call.command);
        const result = await call.executeNested(this.request, call.command);
        this.requestStates.push(result.state);
        return result;
      },
    };
  }
}
