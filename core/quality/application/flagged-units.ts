import type { SamplingPlan } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import type { QualityPorts } from './ports';
import { findingsOfSourceLine, type SourceLine } from './read-request-findings';

/** A unit with the code receiving knows it by. */
interface CodedUnit {
  readonly id: string;
  readonly label: string;
}

/**
 * The units of a new inspection that receiving flagged, by id. None unless the plan's switch is on:
 * core does not assume that a flagged unit is always inspected.
 */
export async function flaggedUnitIds(
  tx: AppDatabase,
  receivingFindings: QualityPorts['receivingFindings'],
  { plan, source, units }: { plan: SamplingPlan; source: SourceLine; units: readonly CodedUnit[] },
): Promise<ReadonlySet<string>> {
  if (!plan.flaggedUnitsJoin) {
    return new Set();
  }
  const findings = await findingsOfSourceLine(tx, receivingFindings, source);
  const flaggedCodes = new Set(findings.map((finding) => finding.packageCode));
  return new Set(units.filter((unit) => flaggedCodes.has(unit.label)).map((unit) => unit.id));
}
