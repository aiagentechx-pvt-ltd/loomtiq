import { useState } from 'react';
import {
  productionReportCommandSchema,
  type ProductionReportCommand,
  type ProductionResult,
  type RequestableItem,
} from '@loomtiq/contracts';
import { parseDecimal } from '@loomtiq/decimal';
import { isKnownUnit, unitDecimals } from '@loomtiq/quantity';
import { branchPlainDate, useHeldCommand, useIntentCommandId } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { InventoryCommandFailure } from './http-inventory-command-api';

/** The document type a production output names as its source. */
const PRODUCTION_JOB_TYPE = 'job';

/** Where a problem shows: beside one field of the receipt. */
type ProblemPlace = 'job' | 'item' | 'variant' | 'quantity' | 'place' | 'package' | 'group';

type Problems = Readonly<Partial<Record<ProblemPlace, string>>>;

/** The fields that belong to the chosen item: they start again when another item is chosen. */
const itemPlaces: readonly ProblemPlace[] = ['item', 'variant', 'package', 'group'];

interface ReceiptDraft {
  jobCode: string;
  item: RequestableItem | undefined;
  variantId: string;
  quantity: string;
  placeId: string;
  packageCode: string;
  groupCode: string;
  /** Text in the scan boxes that Enter has not ended: it is not a code, and it blocks the receipt. */
  pendingPackage: string;
  pendingGroup: string;
}

const blankDraft: ReceiptDraft = {
  jobCode: '',
  item: undefined,
  variantId: '',
  quantity: '',
  placeId: '',
  packageCode: '',
  groupCode: '',
  pendingPackage: '',
  pendingGroup: '',
};

export interface ReceiveTypeKeys {
  packageTypeKey: string;
  /** Null when the edition has no parent unit level. */
  groupTypeKey: string | null;
}

const placeByField: Readonly<Record<string, ProblemPlace>> = {
  itemId: 'item',
  variantId: 'variant',
  quantity: 'quantity',
  toLocationId: 'place',
  handlingUnit: 'package',
};

/** The field a refusal path names, such as `produced.0.handlingUnit.parent`, or null when none shows it. */
function placeOfPath(path: readonly string[]): ProblemPlace | null {
  const [head, , field, detail] = path;
  if (head === 'sourceDocument') {
    return 'job';
  }
  if (head === 'toLocationId') {
    return 'place';
  }
  if (head !== 'produced' || field === undefined) {
    return null;
  }
  // A line with no item also has no unit, so the one problem shows at the item.
  if (field === 'quantity' && detail === 'unit') {
    return 'item';
  }
  if (field === 'handlingUnit' && detail === 'parent') {
    return 'group';
  }
  return placeByField[field] ?? null;
}

/** The variants the item lists; none when it has none or has too many to list. */
export const variantsOf = (item: RequestableItem | undefined) => item?.variants ?? [];

/** An item with too many variants to list cannot be received here: none could be chosen. */
export const hasTooManyVariants = (item: RequestableItem | undefined) =>
  item !== undefined && item.variants === undefined;

/** The places the screen shows now. A refusal at any other place goes to the general line. */
function shownPlaces(draft: ReceiptDraft, keys: ReceiveTypeKeys): ReadonlySet<ProblemPlace> {
  const places = new Set<ProblemPlace>(['job', 'item', 'quantity', 'place']);
  if (variantsOf(draft.item).length > 0) {
    places.add('variant');
  }
  if (draft.item?.handlingUnitTracked) {
    places.add('package');
    if (keys.groupTypeKey !== null) {
      places.add('group');
    }
  }
  return places;
}

function receiptBody(draft: ReceiptDraft, keys: ReceiveTypeKeys, businessDate: string) {
  const { item } = draft;
  const group = draft.groupCode.trim();
  return {
    businessDate,
    sourceDocument: { type: PRODUCTION_JOB_TYPE, id: null, code: draft.jobCode.trim() },
    consumed: [],
    produced: [
      {
        itemId: item?.itemId ?? '',
        variantId: draft.variantId === '' ? null : draft.variantId,
        quantity: { value: draft.quantity.trim(), unit: item?.baseUnit ?? '' },
        toLocationId: draft.placeId,
        status: 'available',
        ...(item?.handlingUnitTracked
          ? {
              handlingUnit: {
                code: draft.packageCode.trim(),
                typeKey: keys.packageTypeKey,
                parent:
                  group === '' || keys.groupTypeKey === null
                    ? null
                    : { code: group, typeKey: keys.groupTypeKey },
              },
            }
          : {}),
      },
    ],
  };
}

type Messages = ReturnType<typeof useMessages>;

function problemWords(place: ProblemPlace, t: Messages): string {
  const words: Readonly<Record<ProblemPlace, string>> = {
    job: t('inventory.finishedGoods.error.job'),
    item: t('inventory.finishedGoods.error.item'),
    variant: t('inventory.finishedGoods.error.variant'),
    quantity: t('inventory.finishedGoods.error.quantity'),
    place: t('inventory.finishedGoods.error.place'),
    package: t('inventory.finishedGoods.error.package'),
    group: t('inventory.finishedGoods.error.group'),
  };
  return words[place];
}

/** Whether the typed quantity has more decimals than the unit allows. Trailing zeros are not decimals. */
function hasTooManyDecimals(quantity: string, unit: string): boolean {
  if (!isKnownUnit(unit)) {
    return false;
  }
  try {
    return parseDecimal(quantity).decimalPlaces() > unitDecimals(unit);
  } catch {
    // Text that is not a decimal has its own message from the contract check.
    return false;
  }
}

/** The messages for codes typed without Enter: a half-read scan must not be sent or dropped silently. */
function pendingCodeProblems(draft: ReceiptDraft, t: Messages): Problems {
  const pending = { package: draft.pendingPackage, group: draft.pendingGroup };
  return Object.fromEntries(
    Object.entries(pending)
      .filter(([, text]) => text !== '')
      .map(([place, code]) => [place, t('inventory.finishedGoods.error.notEntered', { code })]),
  );
}

/** The problems found in the draft before it is sent, by where each shows. */
function draftProblems(
  draft: ReceiptDraft,
  issues: readonly { path: readonly PropertyKey[] }[],
  t: Messages,
): { problems: Problems; hasUnplaced: boolean } {
  const places = issues.map((issue) => placeOfPath(issue.path.map(String)));
  if (variantsOf(draft.item).length > 0 && draft.variantId === '') {
    places.push('variant');
  }
  const shown = places.flatMap((place) => (place === null ? [] : [place]));
  const problems: Partial<Record<ProblemPlace, string>> = Object.fromEntries(
    shown.map((place) => [place, problemWords(place, t)]),
  );
  const unit = draft.item?.baseUnit;
  if (unit !== undefined && hasTooManyDecimals(draft.quantity.trim(), unit)) {
    problems.quantity = t('inventory.finishedGoods.error.decimals', { max: unitDecimals(unit) });
  }
  return { problems, hasUnplaced: places.includes(null) };
}

interface Shown {
  problems: Problems;
  failure: string | null;
}

interface ReceiptCheck extends Shown {
  command: ProductionReportCommand | null;
}

/** The command the draft makes, or the problems that stop it, each by where it shows. */
function checkReceipt(input: {
  draft: ReceiptDraft;
  options: ReceiveFinishedGoodsOptions;
  commandIdFor: (key: string) => string;
  t: Messages;
}): ReceiptCheck {
  const { draft, options, commandIdFor, t } = input;
  const pending = pendingCodeProblems(draft, t);
  if (Object.keys(pending).length > 0) {
    return { command: null, problems: pending, failure: null };
  }
  const body = receiptBody(draft, options, branchPlainDate(new Date(), options.timeZone));
  const parsed = productionReportCommandSchema.safeParse({
    commandId: commandIdFor(JSON.stringify(body)),
    ...body,
  });
  const found = draftProblems(draft, parsed.success ? [] : parsed.error.issues, t);
  const isComplete = parsed.success && Object.keys(found.problems).length === 0;
  return {
    command: isComplete ? parsed.data : null,
    problems: found.problems,
    // A problem no field shows must still stop the send in plain words.
    failure: found.hasUnplaced ? t('inventory.finishedGoods.error.invalid') : null,
  };
}

export interface ReceiveFinishedGoodsOptions extends ReceiveTypeKeys {
  api: { productionReport(command: ProductionReportCommand): Promise<ProductionResult> };
  timeZone: string;
  onPosted: (result: ProductionResult) => void;
}

/** The words a refusal gets: at its field when the screen shows one, else as one line above the button. */
function refusalOf(error: InventoryCommandFailure, shown: ReadonlySet<ProblemPlace>): Shown {
  const place = error.field === undefined ? null : placeOfPath(error.field.split('.'));
  const words = error.fieldMessage ?? error.message;
  return place === null || !shown.has(place)
    ? { problems: {}, failure: words }
    : { problems: { [place]: words }, failure: null };
}

/** The places whose message no longer holds after an edit. */
function placesAnsweredBy(edit: Partial<ReceiptDraft>): readonly ProblemPlace[] {
  if (edit.item !== undefined) {
    return itemPlaces;
  }
  if (edit.pendingPackage !== undefined) {
    return ['package'];
  }
  return edit.pendingGroup === undefined ? [] : ['group'];
}

function withoutProblemsAt(places: readonly ProblemPlace[], problems: Problems): Problems {
  return Object.fromEntries(
    Object.entries(problems).filter(([place]) => !places.some((answered) => answered === place)),
  );
}

/** What the user has typed, and the problems shown beside it until an edit answers them. */
function useReceiptDraft() {
  const [shown, setShown] = useState<Shown>({ problems: {}, failure: null });
  const [draft, setDraft] = useState<ReceiptDraft>(blankDraft);

  function change(edit: Partial<ReceiptDraft>) {
    // Enter in a scan box reports the code and then the emptied box: the second edit keeps the first.
    setDraft((before) => ({ ...before, ...edit }));
    setShown((before) => ({
      ...before,
      problems: withoutProblemsAt(placesAnsweredBy(edit), before.problems),
    }));
  }

  return { draft, shown, setShown, change };
}

/**
 * What the user has typed, and the one production report that sends it. While a send is on its way,
 * or its result is not known (`held`), the form is locked: a changed form would be a new intent, and
 * the next press sends the held command again, with its id and its business date.
 */
export function useReceiveFinishedGoods(options: ReceiveFinishedGoodsOptions) {
  const { api, onPosted } = options;
  const t = useMessages();
  const ids = useIntentCommandId();
  const { held, offer, send, dropOffer, notJudgedWords } = useHeldCommand({
    place: 'inventory.receiveFinishedGoods',
    schema: productionReportCommandSchema,
  });
  const { draft, shown, setShown, change } = useReceiptDraft();
  const [isBusy, setIsBusy] = useState(false);
  const [isPosted, setIsPosted] = useState(false);

  function buildCommand(): ProductionReportCommand | null {
    const checked = checkReceipt({ draft, options, commandIdFor: ids.commandIdFor, t });
    setShown(checked);
    return checked.command;
  }

  function failWith(error: unknown) {
    if (error instanceof InventoryCommandFailure) {
      ids.finish();
      setShown(refusalOf(error, shownPlaces(draft, options)));
    } else {
      setShown({ problems: {}, failure: notJudgedWords(error) });
    }
  }

  async function submit() {
    const command = held ?? buildCommand();
    if (command === null) {
      return;
    }
    setIsBusy(true);
    try {
      const result = await send(command, (sent) => api.productionReport(sent));
      ids.finish();
      setShown({ problems: {}, failure: null });
      setIsPosted(true);
      onPosted(result);
    } catch (error) {
      failWith(error);
    } finally {
      setIsBusy(false);
    }
  }

  return {
    draft,
    ...shown,
    isBusy,
    isPosted,
    isLocked: isBusy || held !== null,
    change,
    submit,
    offer,
    /** The job the held receipt names. */
    heldJobCode: held?.sourceDocument?.code,
    drop: () => {
      dropOffer();
      setShown({ problems: {}, failure: null });
    },
  };
}

export type ReceiveFormState = ReturnType<typeof useReceiveFinishedGoods>;
