import { parseDecimal, plainString } from '@loomtiq/decimal';
import { deriveCommandId, type CommandSession } from '@loomtiq/write';
import {
  FINISHED_STATE,
  findCurrentLinesOfUnits,
  findRunOfRequest,
  findUnitsOfInspections,
} from '../infra/inspection-queries';
import { findEarlierRounds } from '../infra/round-queries';
import type { AttributeLink, MeasuredSubject, QualityPorts } from './ports';

const MEASURED_ATTRIBUTES_PURPOSE = 'measured-attributes';

type InspectedUnit = Pick<
  Awaited<ReturnType<typeof findUnitsOfInspections>>[number],
  'id' | 'stockKeyId' | 'state'
>;
type CurrentMeasurement = Pick<
  Awaited<ReturnType<typeof findCurrentLinesOfUnits>>['measurements'][number],
  'unitId' | 'characteristicCode' | 'value' | 'unit'
>;

/** The linked measurements of each finished unit. A unit with none is left out. */
export function measuredSubjects(
  commandId: string,
  inspected: {
    readonly links: readonly AttributeLink[];
    readonly units: readonly InspectedUnit[];
    readonly measurements: readonly CurrentMeasurement[];
  },
): MeasuredSubject[] {
  const { links, units, measurements } = inspected;
  const attributeCodes = new Map(
    links.map((link) => [link.characteristicCode, link.attributeCode]),
  );
  return units
    .filter((unit) => unit.state === FINISHED_STATE)
    .map(({ id, stockKeyId }) => ({
      commandId: deriveCommandId(commandId, `${MEASURED_ATTRIBUTES_PURPOSE}:${stockKeyId}`),
      stockKeyId,
      values: measurements
        .filter((measurement) => measurement.unitId === id)
        .flatMap(({ characteristicCode, value, unit }) => {
          const attributeCode = attributeCodes.get(characteristicCode);
          if (attributeCode === undefined) {
            return [];
          }
          return [{ attributeCode, value: plainString(parseDecimal(value)), unit }];
        }),
    }))
    .filter((subject) => subject.values.length > 0);
}

/**
 * Hands the linked measurements of a request to the host, in one call: those of its own inspection and
 * of the rounds before it, because a decision to inspect more hands on nothing. Nothing is read
 * when no standard links a characteristic. A standard the host no longer lists has no links: that
 * must not stop the decision.
 */
export async function recordMeasuredValues(
  {
    tx,
    input,
    executeNested,
  }: Pick<
    CommandSession<{ commandId: string; requestId: string }>,
    'tx' | 'input' | 'executeNested'
  >,
  branchId: string,
  {
    standards,
    recordMeasuredAttributes,
  }: Pick<QualityPorts, 'standards' | 'recordMeasuredAttributes'>,
): Promise<void> {
  const linksByStandard = new Map(
    standards?.().map(({ standard, attributeLinks = [] }) => [standard.code, attributeLinks]),
  );
  const hasLinks = [...linksByStandard.values()].some((links) => links.length > 0);
  if (!recordMeasuredAttributes || !hasLinks) {
    return;
  }
  const run = await findRunOfRequest(tx, branchId, input.requestId);
  const rounds = await findEarlierRounds(tx, input.requestId);
  // Every round is judged by the standard of the first one.
  const standardCode = run?.standardCode ?? rounds[0]?.standard.standardCode;
  const links = standardCode === undefined ? undefined : linksByStandard.get(standardCode);
  if (!links?.length) {
    return;
  }
  const inspectionIds = [...(run ? [run] : []), ...rounds].map((round) => round.inspectionId);
  const units = await findUnitsOfInspections(tx, inspectionIds);
  const { measurements } = await findCurrentLinesOfUnits(
    tx,
    units.map((unit) => unit.id),
  );
  const subjects = measuredSubjects(input.commandId, { links, units, measurements });
  if (subjects.length > 0) {
    await recordMeasuredAttributes(tx, { executeNested, branchId, subjects });
  }
}
