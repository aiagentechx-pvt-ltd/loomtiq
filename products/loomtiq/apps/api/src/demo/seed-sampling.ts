import type { InspectionRequestResult } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { startInspectionCommand, type QualityPorts } from '@loomtiq/quality';
import { executeCommand } from '@loomtiq/write';
import type { ModulePorts } from '../modules/ports';
import { demoSamplingPlan } from './seed-quality-data';
import { seedReceivedRolls, type ReceivedRollsSeedInput } from './seed-received-rolls';
import { demoSampledRollOrder } from './seed-roll-data';

/** Receives rolls and starts their inspection with a sampling plan; returns the order's id. */
export async function seedSampledInspection(input: ReceivedRollsSeedInput): Promise<string> {
  const requests: InspectionRequestResult[] = [];
  const purchaseOrderId = await seedReceivedRolls({
    ...input,
    ports: withRequestsNoted(input.ports, requests),
    order: demoSampledRollOrder,
  });
  const [request] = requests;
  if (!request) {
    throw new Error(
      `Receiving ${demoSampledRollOrder.deliveryNoteRef} opened no inspection request.`,
    );
  }
  await startSampledInspection(input, request);
  return purchaseOrderId;
}

/** The confirm of a goods receipt does not name the inspection requests it opens, so they are noted here. */
function withRequestsNoted(ports: ModulePorts, requests: InspectionRequestResult[]): ModulePorts {
  const { purchasing } = ports;
  return {
    ...ports,
    purchasing: {
      ...purchasing,
      createInspectionRequest: async (call) => {
        const request = await purchasing.createInspectionRequest(call);
        requests.push(request);
        return request;
      },
    },
  };
}

async function startSampledInspection(
  { caller, branchId, ports, today }: ReceivedRollsSeedInput,
  { requestId, version }: InspectionRequestResult,
): Promise<void> {
  const { scoringMethods, tenantLimits, receivingFindings } = ports.quality;
  const sampled = sampledStandard(ports.quality);
  const command = startInspectionCommand({
    branchId,
    // Without `tenantSampling`: a tenant has numbers only for a plan of the pack.
    ports: { standards: () => [sampled], scoringMethods, tenantLimits, receivingFindings },
  });
  await executeCommand(caller, command, {
    commandId: uuidv7(),
    businessDate: today,
    requestId,
    expectedRequestVersion: version,
    standardCode: sampled.standard.code,
  });
}

/**
 * The pack's default standard with the demo's plan. The pack has none, because a plan there would
 * hold for every tenant; an inspection keeps the plan it started with.
 */
function sampledStandard({ standards }: QualityPorts) {
  const chosen = standards?.().find(({ standard }) => standard.isDefault);
  if (!chosen) {
    throw new Error('The pack has no default inspection standard to sample with.');
  }
  return { ...chosen, standard: { ...chosen.standard, sampling: demoSamplingPlan } };
}
