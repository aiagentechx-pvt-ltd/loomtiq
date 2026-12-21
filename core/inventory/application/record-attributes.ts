import { permissionKey } from '@loomtiq/auth';
import {
  handlingUnitErrors,
  recordAttributesCommandSchema,
  recordAttributesResultSchema,
  type RecordAttributesCommand,
  type RecordAttributesResult,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import type { CommandDefinition } from '@loomtiq/write';
import { checkAttributeValues } from '../domain/attribute-values';
import { attributeSave } from '../domain/permissions';
import type { TrackingDefinitions } from '../domain/tracking-pack';
import { appendAttributeValues } from '../infra/attribute-value-repository';
import { findHandlingUnits } from '../infra/handling-unit-repository';
import { findLots } from '../infra/lot-repository';
import { attributeRow, definitionOf, shownAttributeValue, trackingErrorOf } from './inbound-lots';
import { refuse, refuseWith } from './line-support';
import type { InventoryPorts } from './ports';

const LOT_NOT_FOUND = 'The lot was not found.';
const HANDLING_UNIT_NOT_FOUND = 'The handling unit was not found.';

export interface RecordAttributesFactoryInput {
  /** The principal's active branch, never a body field. */
  readonly branchId: string;
  readonly ports: InventoryPorts;
}

/** The stored row a value is recorded on; its ids and type come from the database. */
interface AttributeSubject {
  readonly lotId: string | null;
  readonly handlingUnitId: string | null;
  /** Only a handling unit has a type, and the type limits the codes it takes. */
  readonly typeKey: string | undefined;
}

async function subjectOf(
  tx: AppDatabase,
  target: RecordAttributesCommand['target'],
  branchId: string,
): Promise<AttributeSubject> {
  if (target.kind === 'lot') {
    const lot = (await findLots(tx, [target.id])).get(target.id);
    if (lot === undefined) {
      refuse('target.id', LOT_NOT_FOUND, target.id);
    }
    return { lotId: lot.id, handlingUnitId: null, typeKey: undefined };
  }
  const unit = (await findHandlingUnits(tx, [target.id])).get(target.id);
  if (unit === undefined) {
    refuse('target.id', HANDLING_UNIT_NOT_FOUND, target.id);
  }
  if (unit.branchId !== branchId) {
    refuseWith(handlingUnitErrors.notHere, 'target.id', target.id);
  }
  return { lotId: null, handlingUnitId: unit.id, typeKey: unit.typeKey };
}

function refuseBadValues(
  input: RecordAttributesCommand,
  subject: AttributeSubject,
  definitions: TrackingDefinitions,
): void {
  const [problem] = checkAttributeValues(definitions.attributes, {
    target: input.target.kind,
    values: input.attributes,
    handlingUnitTypeKey: subject.typeKey,
    handlingUnitTypes: definitions.handlingUnitTypes,
  });
  if (problem === undefined) {
    return;
  }
  refuseWith(
    trackingErrorOf(problem.problem),
    `attributes.${problem.index}`,
    shownAttributeValue(problem, input.attributes),
  );
}

/** Adds measured values to a lot or a handling unit next to the supplier's; never overwrites. */
export function recordAttributesCommand(
  factory: RecordAttributesFactoryInput,
): CommandDefinition<RecordAttributesCommand, RecordAttributesResult> {
  return {
    module: 'inventory',
    name: 'record_attributes',
    permission: { kind: 'catalogue', key: permissionKey(attributeSave) },
    schema: recordAttributesCommandSchema,
    commandId: (input) => input.commandId,
    resultSchema: recordAttributesResultSchema,
    handle: async ({ input, tx, stamp, scope }) => {
      if (!scope.branchIds.includes(factory.branchId)) {
        refuse('branch', 'The branch is outside your scope.', factory.branchId);
      }
      const subject = await subjectOf(tx, input.target, factory.branchId);
      const definitions = factory.ports.trackingDefinitions();
      refuseBadValues(input, subject, definitions);
      const attributeValueIds = await appendAttributeValues(
        tx,
        stamp,
        input.attributes.map((attribute, index) =>
          attributeRow({
            owner: subject,
            definition: definitionOf(definitions.attributes, attribute.code),
            attribute,
            field: `attributes.${index}`,
            reasonCode: input.reasonCode,
          }),
        ),
      );
      const [firstValueId] = attributeValueIds;
      if (firstValueId === undefined) {
        throw new Error('Recording attribute values stored no row.');
      }
      return {
        result: { commandId: input.commandId, attributeValueIds: [...attributeValueIds] },
        auditedRows: [
          {
            entity: 'attribute_value',
            entityId: firstValueId,
            action: 'insert',
            branchId: input.target.kind === 'handling_unit' ? factory.branchId : null,
            fields: [
              { field: 'subject_kind', after: input.target.kind },
              { field: 'subject_id', after: input.target.id },
              {
                field: 'attribute_codes',
                after: input.attributes.map(({ code }) => code).join(','),
              },
              { field: 'reason_code', after: input.reasonCode },
            ],
          },
        ],
      };
    },
  };
}
