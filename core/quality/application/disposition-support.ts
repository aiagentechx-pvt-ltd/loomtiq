import type { AuditedRow } from '@loomtiq/write';
import type { RequestToDecide } from '../infra/disposition-repository';

export interface HeldStock {
  readonly stockKeyId: string;
  /** The column case has no handling unit, so the line carries the request's lot code. */
  readonly handlingUnitCode: string;
  readonly quantity: { value: string; unit: string };
}

/** Key rows win over the column; a request with neither holds nothing to move. */
export function heldStock(request: RequestToDecide): readonly HeldStock[] {
  if (request.stockKeys.length > 0) {
    return request.stockKeys.map((key) => ({
      stockKeyId: key.stockKeyId,
      handlingUnitCode: key.handlingUnitCode,
      quantity: { value: key.quantityValue, unit: key.quantityUnit },
    }));
  }
  if (request.stockKeyId === null) {
    return [];
  }
  return [
    {
      stockKeyId: request.stockKeyId,
      handlingUnitCode: request.lotCode,
      quantity: { value: request.lotValue, unit: request.lotUnit },
    },
  ];
}

export function auditedDecision(input: {
  branchId: string;
  dispositionId: string;
  request: RequestToDecide;
  action: string;
  state: string;
  lineCount: number;
  decidedOn: string | null;
  /** Only for a decision that asks for more units. */
  furtherUnits?: number;
}): readonly AuditedRow[] {
  const { branchId, dispositionId, request, furtherUnits } = input;
  return [
    {
      entity: 'disposition',
      entityId: dispositionId,
      action: 'insert',
      branchId,
      fields: [
        { field: 'request_id', after: request.id },
        { field: 'action', after: input.action },
        { field: 'state', after: input.state },
        { field: 'line_count', after: String(input.lineCount) },
        { field: 'decided_on', after: input.decidedOn },
        ...(furtherUnits === undefined
          ? []
          : [{ field: 'further_units', after: String(furtherUnits) }]),
      ],
    },
    {
      entity: 'inspection_request',
      entityId: request.id,
      action: 'update',
      branchId,
      fields: [{ field: 'state', before: request.state, after: 'decided' }],
    },
  ];
}
