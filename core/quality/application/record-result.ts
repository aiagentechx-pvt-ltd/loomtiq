import {
  captureErrors,
  captureResultSchema,
  recordCharacteristicResultSchema,
  type InspectionStandard,
  type RecordCharacteristicResultInput,
} from '@loomtiq/contracts';
import { permissionKey } from '@loomtiq/auth';
import { uuidv7 } from '@loomtiq/db';
import { isKnownUnit, unitInfo } from '@loomtiq/quantity';
import type { CommandDefinition } from '@loomtiq/write';
import { inspectionSave } from '../domain/permissions';
import { findCurrentCharacteristicCodes, insertMeasurement } from '../infra/result-line-repository';
import { auditedLine, CaptureRefusal, loadOpenUnit, type CaptureResult } from './capture-support';
import type { QualityPorts } from './ports';

export interface RecordResultFactoryInput {
  /** The principal's active branch, never a body field. */
  readonly branchId: string;
  readonly ports: Pick<QualityPorts, 'standards'>;
}

type Characteristic = InspectionStandard['characteristics'][number];

function characteristicOf(
  { standards }: Pick<QualityPorts, 'standards'>,
  standardCode: string,
  characteristicCode: string,
): Characteristic {
  if (!standards) {
    throw new Error('Recording a result needs the standards port, and the host did not wire it.');
  }
  const listed = standards().find((entry) => entry.standard.code === standardCode);
  if (!listed) {
    throw new Error(`The inspection names standard ${standardCode}, which the host does not list.`);
  }
  const found = listed.standard.characteristics.find((entry) => entry.code === characteristicCode);
  if (!found) {
    throw new CaptureRefusal(captureErrors.characteristicNotInStandard, 'characteristicCode');
  }
  return found;
}

/** Decimals the value carries, ignoring trailing zeros: "2.50" has one. */
function fractionDigits(value: string): number {
  const fraction = value.split('.')[1] ?? '';
  return fraction.replace(/0+$/, '').length;
}

/** A scoring method has to compare the value with the standard's, so its unit must convert to that one. */
function convertsTo(standardUnit: string, unit: string): boolean {
  if (!isKnownUnit(unit) || !isKnownUnit(standardUnit)) {
    return false;
  }
  const from = unitInfo(unit);
  const to = unitInfo(standardUnit);
  const haveFactors = from.factor !== null && to.factor !== null;
  return unit === standardUnit || (from.dimension === to.dimension && haveFactors);
}

/** The unit converts to the standard's, and the value has no more decimals than the unit allows. */
function refuseUnfitValue(characteristic: Characteristic, value: { value: string; unit: string }) {
  if (!convertsTo(characteristic.unit, value.unit)) {
    throw new CaptureRefusal(captureErrors.characteristicUnitInvalid, 'value.unit');
  }
  if (fractionDigits(value.value) > unitInfo(value.unit).decimals) {
    throw new CaptureRefusal(captureErrors.characteristicUnitInvalid, 'value.value');
  }
}

export function recordResultCommand(
  factory: RecordResultFactoryInput,
): CommandDefinition<RecordCharacteristicResultInput, CaptureResult> {
  return {
    module: 'quality',
    name: 'record_characteristic_result',
    permission: { kind: 'catalogue', key: permissionKey(inspectionSave) },
    schema: recordCharacteristicResultSchema,
    commandId: (input) => input.commandId,
    resultSchema: captureResultSchema,
    handle: async (session) => {
      const { input, tx, stamp, actor } = session;
      const unit = await loadOpenUnit(session, factory.branchId, input.inspectionUnitId);
      const characteristic = characteristicOf(
        factory.ports,
        unit.standardCode,
        input.characteristicCode,
      );
      refuseUnfitValue(characteristic, input.value);
      const recorded = await findCurrentCharacteristicCodes(tx, unit.id);
      if (recorded.includes(input.characteristicCode)) {
        throw new CaptureRefusal(captureErrors.characteristicAlreadyRecorded, 'characteristicCode');
      }
      const lineId = uuidv7();
      await insertMeasurement(tx, stamp, {
        id: lineId,
        branchId: factory.branchId,
        unitId: unit.id,
        characteristicCode: input.characteristicCode,
        value: input.value.value,
        unit: input.value.unit,
        recordedByName: actor.label,
      });
      return {
        result: { commandId: input.commandId, lineId },
        auditedRows: auditedLine('characteristic_result', {
          id: lineId,
          branchId: factory.branchId,
          fields: [
            { field: 'unit_id', after: unit.id },
            { field: 'characteristic_code', after: input.characteristicCode },
            { field: 'value', after: input.value.value },
            { field: 'unit', after: input.value.unit },
          ],
        }),
      };
    },
  };
}
