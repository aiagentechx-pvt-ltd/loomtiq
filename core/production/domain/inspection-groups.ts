/** Posted output that waits for an inspection. */
interface HeldOutput {
  readonly itemId: string;
  readonly variantId: string | null;
  readonly lotCode: string | null;
  /** Null for loose stock. */
  readonly handlingUnitCode: string | null;
  readonly stockKeyId: string;
}

/** Whether one inspection covers both: the handling units of one lot, or loose stock that lies together. */
function areInspectedTogether(one: HeldOutput, other: HeldOutput): boolean {
  if (one.handlingUnitCode === null || other.handlingUnitCode === null) {
    return one.stockKeyId === other.stockKeyId;
  }
  return (
    one.itemId === other.itemId &&
    one.variantId === other.variantId &&
    one.lotCode === other.lotCode
  );
}

/** The output of a report by the inspection it needs, each with its first line first. */
export function inspectionGroups<Held extends HeldOutput>(
  outputs: readonly Held[],
): (readonly [Held, ...Held[]])[] {
  const groups: [Held, ...Held[]][] = [];
  for (const output of outputs) {
    const group = groups.find(([first]) => areInspectedTogether(first, output));
    if (group === undefined) {
      groups.push([output]);
    } else {
      group.push(output);
    }
  }
  return groups;
}
