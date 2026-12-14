import { useEffect, useRef, useState } from 'react';
import {
  finishCountingCommandSchema,
  inventoryCommandLimits,
  recordCountedQuantitiesCommandSchema,
  stockCountErrors,
  type RecordCountedQuantitiesCommand,
  type StockCountSheet,
} from '@loomtiq/contracts';
import { branchPlainDate, newCommandId, useIntentCommandId } from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import { InventoryCommandFailure } from './http-inventory-command-api';
import type { StockCountApi } from './stock-count-api';
import { type CountDrafts, type SheetLine, typedOf } from './record-count-drafts';

type Messages = ReturnType<typeof useMessages>;

function chunkBy<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let offset = 0; offset < items.length; offset += size) {
    chunks.push(items.slice(offset, offset + size));
  }
  return chunks;
}

function failureWords(error: unknown, t: Messages): string {
  if (!(error instanceof InventoryCommandFailure)) {
    return t('inventory.stockCount.error.send');
  }
  if (error.code === stockCountErrors.scopeChanged.code) {
    return t('inventory.stockCount.error.scopeChanged');
  }
  if (error.code === stockCountErrors.linesUncounted.code) {
    return t('inventory.stockCount.error.linesUncounted');
  }
  if (error.code === stockCountErrors.stateNotAllowed.code) {
    return t('inventory.stockCount.error.stateNotAllowed');
  }
  return error.message;
}

function saveIntentKey(
  groups: readonly (readonly SheetLine[])[],
  drafts: Readonly<Record<string, string>>,
): string {
  return JSON.stringify(
    groups.map((group) =>
      group.map((line) => ({
        countLineId: line.countLineId,
        counted: typedOf(line, drafts).trim(),
        unit: line.baseUnit,
      })),
    ),
  );
}

/** One command id per save group; cleared when every group of that save succeeds. */
function useSaveGroupIds() {
  const saveKey = useRef<string | null>(null);
  const groupIds = useRef<Map<number, string>>(new Map());

  return {
    commandIdFor(
      groupIndex: number,
      groups: readonly (readonly SheetLine[])[],
      drafts: Readonly<Record<string, string>>,
    ): string {
      const key = saveIntentKey(groups, drafts);
      if (saveKey.current !== key) {
        saveKey.current = key;
        groupIds.current = new Map();
      }
      const known = groupIds.current.get(groupIndex);
      if (known !== undefined) {
        return known;
      }
      const created = newCommandId();
      groupIds.current.set(groupIndex, created);
      return created;
    },
    finish() {
      saveKey.current = null;
      groupIds.current = new Map();
    },
  };
}

type SaveGroupIds = ReturnType<typeof useSaveGroupIds>;

async function sendGroupedRecords(
  api: StockCountApi,
  input: {
    sheet: StockCountSheet;
    changedLines: readonly SheetLine[];
    drafts: Readonly<Record<string, string>>;
    businessDate: string;
    saveIds: SaveGroupIds;
  },
): Promise<number> {
  const groups = chunkBy(input.changedLines, inventoryCommandLimits.linesMax);
  let nextVersion = input.sheet.version;
  for (let groupIndex = 0; groupIndex < groups.length; groupIndex += 1) {
    const group = groups[groupIndex];
    if (group === undefined) {
      continue;
    }
    const lines = group.map((line) => ({
      countLineId: line.countLineId,
      counted: { value: typedOf(line, input.drafts).trim(), unit: line.baseUnit },
    }));
    const command = {
      commandId: input.saveIds.commandIdFor(groupIndex, groups, input.drafts),
      businessDate: input.businessDate,
      stockCountId: input.sheet.stockCountId,
      lines,
    } satisfies RecordCountedQuantitiesCommand;
    const parsed = recordCountedQuantitiesCommandSchema.safeParse(command);
    if (!parsed.success) {
      throw new Error('invalid');
    }
    const result = await api.record(parsed.data);
    nextVersion = result.version;
  }
  return nextVersion;
}

export function useSheetVersion(sheet: StockCountSheet) {
  const [version, setVersion] = useState(sheet.version);
  useEffect(() => {
    setVersion(sheet.version);
  }, [sheet.stockCountId, sheet.version]);
  return [version, setVersion] as const;
}

type SheetVersionState = ReturnType<typeof useSheetVersion>;

export interface UseCountCommandsOptions {
  api: StockCountApi;
  sheet: StockCountSheet;
  drafts: CountDrafts;
  versionState: SheetVersionState;
  onSaved: () => void;
}

export function useCountCommands(options: UseCountCommandsOptions) {
  const t = useMessages();
  const { timeZone } = useBranchClock();
  const saveIds = useSaveGroupIds();
  const finishIds = useIntentCommandId();
  const [version, setVersion] = options.versionState;
  const [failure, setFailure] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isFinishing, setIsFinishing] = useState(false);
  const { api, sheet, drafts, onSaved } = options;

  async function save() {
    await runSave({
      api,
      sheet,
      drafts,
      saveIds,
      version,
      timeZone,
      t,
      setFailure,
      setIsSaving,
      setVersion,
      onSaved,
    });
  }

  async function finish() {
    await runFinish({
      api,
      sheet,
      version,
      timeZone,
      finishIds,
      t,
      setFailure,
      setIsFinishing,
      setVersion,
      onSaved,
    });
  }

  return { failure, isSaving, isFinishing, save, finish };
}

async function runSave(input: {
  api: StockCountApi;
  sheet: StockCountSheet;
  drafts: CountDrafts;
  saveIds: SaveGroupIds;
  version: number;
  timeZone: string;
  t: Messages;
  setFailure: (words: string | null) => void;
  setIsSaving: (busy: boolean) => void;
  setVersion: (version: number) => void;
  onSaved: () => void;
}) {
  input.setFailure(null);
  input.setIsSaving(true);
  const savedLineIds = input.drafts.changedLines.map((line) => line.countLineId);
  try {
    const nextVersion = await sendGroupedRecords(input.api, {
      sheet: input.sheet,
      changedLines: input.drafts.changedLines,
      drafts: input.drafts.drafts,
      businessDate: branchPlainDate(new Date(), input.timeZone),
      saveIds: input.saveIds,
    });
    input.saveIds.finish();
    input.setVersion(nextVersion);
    input.drafts.clearSavedDrafts(savedLineIds);
    input.onSaved();
  } catch (error) {
    input.setFailure(
      error instanceof Error && error.message === 'invalid'
        ? input.t('inventory.stockCount.error.invalid')
        : failureWords(error, input.t),
    );
    if (error instanceof InventoryCommandFailure) {
      input.saveIds.finish();
    }
  } finally {
    input.setIsSaving(false);
  }
}

async function runFinish(input: {
  api: StockCountApi;
  sheet: StockCountSheet;
  version: number;
  timeZone: string;
  finishIds: ReturnType<typeof useIntentCommandId>;
  t: Messages;
  setFailure: (words: string | null) => void;
  setIsFinishing: (busy: boolean) => void;
  setVersion: (version: number) => void;
  onSaved: () => void;
}) {
  input.setFailure(null);
  input.setIsFinishing(true);
  try {
    const payloadKey = JSON.stringify({
      stockCountId: input.sheet.stockCountId,
      expectedVersion: input.version,
    });
    const command = finishCountingCommandSchema.safeParse({
      commandId: input.finishIds.commandIdFor(payloadKey),
      businessDate: branchPlainDate(new Date(), input.timeZone),
      stockCountId: input.sheet.stockCountId,
      expectedVersion: input.version,
    });
    if (!command.success) {
      throw new Error(input.t('inventory.stockCount.error.invalid'));
    }
    const result = await input.api.finish(command.data);
    input.finishIds.finish();
    input.setVersion(result.version);
    input.onSaved();
  } catch (error) {
    input.setFailure(
      error instanceof Error && error.message === input.t('inventory.stockCount.error.invalid')
        ? error.message
        : failureWords(error, input.t),
    );
    if (error instanceof InventoryCommandFailure) {
      input.finishIds.finish();
    }
  } finally {
    input.setIsFinishing(false);
  }
}
