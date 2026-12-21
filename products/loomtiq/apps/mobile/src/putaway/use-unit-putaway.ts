import { useEffect, useRef, useState } from 'react';
import {
  handlingUnitPaths,
  inventoryReadPaths,
  moveHandlingUnitsCommandSchema,
  moveHandlingUnitsResultSchema,
  scanResultSchema,
} from '@loomtiq/contracts';
import type { Reachability } from '@loomtiq/mobile-kit';
import { newUuidV7 } from '@loomtiq/mobile-kit/device';
import { scanAccepted, scanRefused } from '@loomtiq/mobile-ui';
import { useFieldApi } from '../api/field-api-context';
import {
  scanFailureNotice,
  scanRefusalNotice,
  sendFailureNotice,
  wordsNotice,
  type Notice,
} from './putaway-notices';
import {
  NOTHING_SCANNED,
  applyScan,
  type HandlingUnitRow,
  type PutawayProgress,
} from './putaway-steps';

interface UnitPutawayInput {
  unit: HandlingUnitRow;
  connection: Reachability;
  /** Null when the person has no branch; undefined until the working context answers. */
  businessDate: string | null | undefined;
  onPutAway: (code: string) => void;
}

/** One id per intent: the same unit, bin and date reuse it on every retry (rule 11). */
function useIntentCommandId(): (intentKey: string) => string {
  const intent = useRef<{ intentKey: string; commandId: string } | undefined>(undefined);
  return (intentKey) => {
    if (intent.current?.intentKey !== intentKey) {
      intent.current = { intentKey, commandId: newUuidV7() };
    }
    return intent.current.commandId;
  };
}

/** The scans of one put-away. A newer scan or leaving the screen drops an older answer. */
function useScanSteps(
  { unit, connection }: UnitPutawayInput,
  busy: { current: boolean },
  setNotice: (notice: Notice | undefined) => void,
) {
  const api = useFieldApi();
  const [progress, setProgress] = useState<PutawayProgress>(NOTHING_SCANNED);
  const [lastCode, setLastCode] = useState<string>();
  const latestScan = useRef(0);
  useEffect(
    () => () => {
      latestScan.current += 1;
    },
    [],
  );

  const refuse = (notice: Notice) => {
    scanRefused();
    setNotice(notice);
  };

  const handleScan = async (code: string) => {
    if (busy.current) return;
    latestScan.current += 1;
    const mine = latestScan.current;
    setLastCode(code);
    setNotice(undefined);
    if (connection === 'offline') {
      refuse(wordsNotice('floor.off.needsNetwork'));
      return;
    }
    try {
      const path = `${inventoryReadPaths.scan}?scanned=${encodeURIComponent(code)}`;
      const { references } = await api.read(path, scanResultSchema);
      if (mine !== latestScan.current) return;
      const verdict = applyScan(progress, unit.handlingUnit.id, references);
      if (verdict.kind === 'accepted') {
        scanAccepted();
        setProgress(verdict.progress);
      } else if (references.length === 0) {
        refuse(wordsNotice('floor.home.noMatch', { code }));
      } else {
        refuse(scanRefusalNotice(verdict.reason, unit.handlingUnit.code));
      }
    } catch (error) {
      if (mine === latestScan.current) refuse(scanFailureNotice(error));
    }
  };

  return { progress, lastCode, handleScan };
}

/** The one put-away for a unit: its scans, its notice, and the confirm that posts it. */
export function useUnitPutaway(input: UnitPutawayInput) {
  const { unit, businessDate, onPutAway } = input;
  const api = useFieldApi();
  const busy = useRef(false);
  const commandIdFor = useIntentCommandId();
  const [notice, setNotice] = useState<Notice>();
  const { progress, lastCode, handleScan } = useScanSteps(input, busy, setNotice);

  const confirm = async () => {
    const toLocationId = progress.bin?.locationId;
    if (busy.current || toLocationId === undefined || typeof businessDate !== 'string') return;
    busy.current = true;
    setNotice(undefined);
    const lines = [{ handlingUnitId: unit.handlingUnit.id, toLocationId }];
    const command = moveHandlingUnitsCommandSchema.safeParse({
      commandId: commandIdFor(JSON.stringify({ lines, businessDate })),
      businessDate,
      lines,
    });
    try {
      if (!command.success) {
        setNotice(wordsNotice('floor.putaway.sendFailed'));
        return;
      }
      await api.send(handlingUnitPaths.putAway, command.data, moveHandlingUnitsResultSchema);
      onPutAway(unit.handlingUnit.code);
    } catch (error) {
      setNotice(sendFailureNotice(error));
    } finally {
      busy.current = false;
    }
  };

  return { progress, notice, setNotice, lastCode, handleScan, confirm };
}
