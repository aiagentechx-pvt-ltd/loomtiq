import {
  captureErrors,
  captureResultSchema,
  recordDefectSchema,
  type RecordDefectInput,
} from '@loomtiq/contracts';
import { permissionKey } from '@loomtiq/auth';
import { uuidv7 } from '@loomtiq/db';
import { isKnownUnit, unitInfo } from '@loomtiq/quantity';
import type { CommandDefinition } from '@loomtiq/write';
import { inspectionSave } from '../domain/permissions';
import { insertDefect } from '../infra/result-line-repository';
import { auditedLine, CaptureRefusal, type CaptureResult } from './capture-support';
import { attachDefectPhotos } from './defect-photos';
import type { QualityPorts } from './ports';
import { loadUnitToInspect } from './sampled-unit';

const POSITION_DIMENSION = 'length';

export interface RecordDefectFactoryInput {
  /** The principal's active branch, never a body field. */
  readonly branchId: string;
  readonly ports: Pick<QualityPorts, 'defectCatalogue'>;
}

/** The defect, its class and its zone must all be in the pack's catalogue; the position is a length. */
function refuseUncatalogued(
  { defectCatalogue }: Pick<QualityPorts, 'defectCatalogue'>,
  input: RecordDefectInput,
): void {
  if (!defectCatalogue) {
    throw new Error(
      'Recording a defect needs the defectCatalogue port, and the host did not wire it.',
    );
  }
  const catalogue = defectCatalogue();
  const defect = catalogue.defects.find((entry) => entry.code === input.defectCode);
  if (!defect) {
    throw new CaptureRefusal(captureErrors.defectNotInCatalogue, 'defectCode');
  }
  if (!defect.severityClasses.includes(input.severityClass)) {
    throw new CaptureRefusal(captureErrors.severityClassNotAllowed, 'severityClass');
  }
  if (input.zone !== null && !catalogue.zones.some((entry) => entry.code === input.zone)) {
    throw new CaptureRefusal(captureErrors.zoneNotInCatalogue, 'zone');
  }
  const along = input.along;
  if (
    along !== null &&
    !(isKnownUnit(along.unit) && unitInfo(along.unit).dimension === POSITION_DIMENSION)
  ) {
    throw new CaptureRefusal(captureErrors.alongUnitInvalid, 'along.unit');
  }
}

export function recordDefectCommand(
  factory: RecordDefectFactoryInput,
): CommandDefinition<RecordDefectInput, CaptureResult> {
  return {
    module: 'quality',
    name: 'record_defect',
    permission: { kind: 'catalogue', key: permissionKey(inspectionSave) },
    schema: recordDefectSchema,
    commandId: (input) => input.commandId,
    resultSchema: captureResultSchema,
    handle: async (session) => {
      const { input, tx, stamp, actor } = session;
      const { unit, auditedJoining } = await loadUnitToInspect(
        session,
        factory.branchId,
        input.inspectionUnitId,
      );
      refuseUncatalogued(factory.ports, input);
      const lineId = uuidv7();
      await insertDefect(tx, stamp, {
        id: lineId,
        branchId: factory.branchId,
        unitId: unit.id,
        defectCode: input.defectCode,
        severityClass: input.severityClass,
        alongValue: input.along?.value ?? null,
        alongUnit: input.along?.unit ?? null,
        zone: input.zone,
        recordedByName: actor.label,
      });
      await attachDefectPhotos(tx, {
        userId: stamp.actorId,
        lineId,
        photoFileIds: input.photoFileIds ?? [],
      });
      return {
        result: { commandId: input.commandId, lineId },
        auditedRows: [
          ...auditedJoining,
          ...auditedLine('defect_record', {
            id: lineId,
            branchId: factory.branchId,
            fields: [
              { field: 'unit_id', after: unit.id },
              { field: 'defect_code', after: input.defectCode },
              { field: 'severity_class', after: input.severityClass },
              { field: 'along_value', after: input.along?.value ?? null },
              { field: 'along_unit', after: input.along?.unit ?? null },
              { field: 'zone', after: input.zone },
            ],
          }),
        ],
      };
    },
  };
}
