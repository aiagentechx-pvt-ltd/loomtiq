import { useEffect, useRef, useState } from 'react';
import {
  finishCountingCommandSchema,
  inventoryCommandLimits,
  recordCountedQuantitiesCommandSchema,
  stockCountErrors,
  type FinishCountingCommand,
  type RecordCountedQuantitiesCommand,
  type StockCountSheet,
} from '@loomtiq/contracts';
import {
  branchPlainDate,
  newCommandId,
  useHeldCommand,
  useIntentCommandId,
} from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import { isAlreadySaved } from '@loomtiq/write/envelope';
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

function refusalWords(error: InventoryCommandFailure, t: Messages): string {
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

/** One command per group of changed lines, or undefined when a quantity is not one the contract takes. */
function recordCommands(input: {
  sheet: StockCountSheet;
  drafts: CountDrafts;
  businessDate: string;
  saveIds: SaveGroupIds;
}): RecordCountedQuantitiesCommand[] | undefined {
  const { changedLines, drafts } = input.drafts;
  const groups = chunkBy(changedLines, inventoryCommandLimits.linesMax);
  const commands = groups.map((group, groupIndex) => ({
    commandId: input.saveIds.commandIdFor(groupIndex, groups, drafts),
    businessDate: input.businessDate,
    stockCountId: input.sheet.stockCountId,
    lines: group.map((line) => ({
      countLineId: line.countLineId,
      counted: { value: typedOf(line, drafts).trim(), unit: line.baseUnit },
    })),
  }));
  return recordCountedQuantitiesCommandSchema.array().safeParse(commands).data;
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

/**
 * Sends one group and returns the sheet's new version, or null when an earlier press already saved
 * it. A group keeps its id only while its quantities stay the same, so the saved counts are these.
 */
async function recordUnlessSaved(
  api: StockCountApi,
  command: RecordCountedQuantitiesCommand,
): Promise<number | null> {
  try {
    return (await api.record(command)).version;
  } catch (error) {
    if (isAlreadySaved(error)) {
      return null;
    }
    throw error;
  }
}

/** Saves the changed quantities, a group at a time. After a lost answer every group is sent again as it was. */
function useSaveCounts({ api, sheet, drafts, versionState, onSaved }: UseCountCommandsOptions) {
  const t = useMessages();
  const { timeZone } = useBranchClock();
  const saveIds = useSaveGroupIds();
  const { held, send, notJudgedWords } = useHeldCommand<RecordCountedQuantitiesCommand[]>();
  const [, setVersion] = versionState;
  const [failure, setFailure] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  /** The sheet's version after the last group, or null when only the reloaded sheet can tell it. */
  async function recordAll(
    commands: readonly RecordCountedQuantitiesCommand[],
  ): Promise<number | null> {
    let lastVersion: number | null = null;
    for (const command of commands) {
      lastVersion = await recordUnlessSaved(api, command);
    }
    return lastVersion;
  }

  async function save() {
    const businessDate = branchPlainDate(new Date(), timeZone);
    const commands = held ?? recordCommands({ sheet, drafts, businessDate, saveIds });
    if (commands === undefined) {
      setFailure(t('inventory.stockCount.error.invalid'));
      return;
    }
    setFailure(null);
    setIsSaving(true);
    try {
      const savedVersion = await send(commands, recordAll);
      if (savedVersion !== null) {
        setVersion(savedVersion);
      }
      saveIds.finish();
      drafts.clearSavedDrafts(
        commands.flatMap((command) => command.lines.map((line) => line.countLineId)),
      );
      onSaved();
    } catch (error) {
      if (error instanceof InventoryCommandFailure) {
        setFailure(refusalWords(error, t));
        saveIds.finish();
      } else {
        setFailure(notJudgedWords(error));
      }
    } finally {
      setIsSaving(false);
    }
  }

  return { failure, setFailure, isSaving, isSaveHeld: held !== null, save };
}

/** Finishes counting at the version last saved. */
function useFinishCounts({ api, sheet, versionState, onSaved }: UseCountCommandsOptions) {
  const t = useMessages();
  const { timeZone } = useBranchClock();
  const finishIds = useIntentCommandId();
  const { held, send, notJudgedWords } = useHeldCommand<FinishCountingCommand>();
  const [version, setVersion] = versionState;
  const [failure, setFailure] = useState<string | null>(null);
  const [isFinishing, setIsFinishing] = useState(false);

  function newCommand(): FinishCountingCommand | undefined {
    const intent = { stockCountId: sheet.stockCountId, expectedVersion: version };
    return finishCountingCommandSchema.safeParse({
      commandId: finishIds.commandIdFor(JSON.stringify(intent)),
      businessDate: branchPlainDate(new Date(), timeZone),
      ...intent,
    }).data;
  }

  async function finish() {
    const command = held ?? newCommand();
    if (command === undefined) {
      setFailure(t('inventory.stockCount.error.invalid'));
      return;
    }
    setFailure(null);
    setIsFinishing(true);
    try {
      const result = await send(command, (sent) => api.finish(sent));
      finishIds.finish();
      setVersion(result.version);
      onSaved();
    } catch (error) {
      if (error instanceof InventoryCommandFailure) {
        setFailure(refusalWords(error, t));
        finishIds.finish();
      } else {
        setFailure(notJudgedWords(error));
      }
    } finally {
      setIsFinishing(false);
    }
  }

  return { failure, setFailure, isFinishing, isFinishHeld: held !== null, finish };
}

/** The two commands of the count sheet. Each press clears what the other one last said. */
export function useCountCommands(options: UseCountCommandsOptions) {
  const saving = useSaveCounts(options);
  const finishing = useFinishCounts(options);

  return {
    failure: saving.failure ?? finishing.failure,
    isSaving: saving.isSaving,
    isFinishing: finishing.isFinishing,
    isSaveHeld: saving.isSaveHeld,
    isFinishHeld: finishing.isFinishHeld,
    save: () => {
      finishing.setFailure(null);
      return saving.save();
    },
    finish: () => {
      saving.setFailure(null);
      return finishing.finish();
    },
  };
}
