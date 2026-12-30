import {
  dispatchGateOutResultSchema,
  dispatchPaths,
  recordDispatchGateOutSchema,
  type DispatchGateOutResult,
  type GatePassRegisterRow,
  type RecordDispatchGateOutInput,
} from '@loomtiq/contracts';
import { newUuidV7 } from '@loomtiq/mobile-kit/device';
import type { SendTarget } from '../production/use-kept-send';
import type { ReadDateNow } from '../putaway/putaway-queue';
import { useGateCommand } from './use-gate-command';

/** The guard enters nothing for a gate-out, so there is nothing to keep beside the command. */
const gateOut: SendTarget<RecordDispatchGateOutInput, null, DispatchGateOutResult> = {
  path: dispatchPaths.gateOut,
  resultSchema: dispatchGateOutResultSchema,
  words: {
    forbidden: 'floor.gate.out.forbidden',
    signedOut: 'floor.receive.action.signedOut',
    unknown: 'floor.receive.action.unknown',
    showsRefusedValue: true,
  },
  kept: new Map(),
};

/** The gate-out of the dispatch on one pass: it takes the stock out of the branch, once. */
export function useDispatchGateOut(
  { gatePassId, document, state }: GatePassRegisterRow,
  employeeCode: string,
  onJudged: () => void,
) {
  const { send, ...command } = useGateCommand(gateOut, {
    keptUnder: `${employeeCode} ${gatePassId}`,
    isOpen: state === 'issued',
    onJudged,
  });
  const confirm = (readDateNow: ReadDateNow) =>
    send(readDateNow, (businessDate) => ({
      work: null,
      command: recordDispatchGateOutSchema.parse({
        commandId: newUuidV7(),
        businessDate,
        dispatchId: document.id,
      }),
    }));
  return { ...command, confirm };
}
