import { permissionKey } from '@loomtiq/auth';
import {
  reverseDocumentMovementCommandSchema,
  reverseDocumentMovementResultSchema,
  type ReverseDocumentMovementCommand,
  type ReverseDocumentMovementResult,
} from '@loomtiq/contracts';
import type { CommandDefinition } from '@loomtiq/write';
import { reversalSave } from '../domain/permissions';
import { assertBranchInScope } from './create-stock';
import { postReversal } from './post-reversal';
import type { ReverseMovementFactoryInput } from './reverse-movement';

/**
 * Corrects one movement of a source document by its mirror, which keeps the document (ADR-0039 D4).
 * For the module that owns the document, as a nested command; the public reversal refuses such a
 * movement, so a route here would let anyone undo that document's posting around its checks.
 */
export function reverseDocumentMovementCommand(
  factory: ReverseMovementFactoryInput,
): CommandDefinition<ReverseDocumentMovementCommand, ReverseDocumentMovementResult> {
  return {
    module: 'inventory',
    name: 'reverse_document_movement',
    permission: { kind: 'catalogue', key: permissionKey(reversalSave) },
    schema: reverseDocumentMovementCommandSchema,
    commandId: (input) => input.commandId,
    resultSchema: reverseDocumentMovementResultSchema,
    handle: async (session) => {
      const { input, scope } = session;
      assertBranchInScope(scope, factory.branchId);
      const posted = await postReversal(session, {
        ...factory,
        ownedDocument: { expected: input.sourceDocument, note: input.note ?? null },
      });
      return {
        result: posted,
        auditedRows: [
          {
            entity: 'movement',
            entityId: posted.movementId,
            action: 'insert',
            branchId: factory.branchId,
            fields: [
              { field: 'movement_type', after: 'reversal' },
              { field: 'reversal_of', after: input.movementId },
              { field: 'source_document_type', after: input.sourceDocument.type },
              { field: 'source_document_code', after: input.sourceDocument.code },
              { field: 'line_count', after: posted.lineIds.length },
            ],
          },
        ],
      };
    },
  };
}
