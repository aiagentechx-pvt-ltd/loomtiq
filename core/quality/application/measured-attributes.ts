import { parseDecimal, plainString } from '@loomtiq/decimal';
import { deriveCommandId, type CommandSession } from '@loomtiq/write';
import {
  FINISHED_STATE,
  findCurrentLinesOfUnits,
  findRunOfRequest,
  findUnitsOfInspection,
} from '../infra/inspection-queries';
import type { AttributeLink, MeasuredSubject, QualityPorts } from './ports';

const MEASURED_ATTRIBUTES_PURPOSE = 'measured-attributes';

type InspectedUnit = Pick<
  Awaited<ReturnType<typeof findUnitsOfInspection>>[number],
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
 * Hands the linked measurements of a request's inspection to the host, in one call. Nothing is read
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
  const links = run && linksByStandard.get(run.standardCode);
  if (!links?.length) {
    return;
  }
  const units = await findUnitsOfInspection(tx, run.inspectionId);
  const { measurements } = await findCurrentLinesOfUnits(
    tx,
    units.map((unit) => unit.id),
  );
  const subjects = measuredSubjects(input.commandId, { links, units, measurements });
  if (subjects.length > 0) {
    await recordMeasuredAttributes(tx, { executeNested, branchId, subjects });
  }
}
