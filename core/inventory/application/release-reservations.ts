import {
  allocationErrors,
  releaseReservationsCommandSchema,
  releaseReservationsResultSchema,
  type ReleaseReservationsCommand,
  type ReleaseReservationsResult,
} from '@loomtiq/contracts';
import { permissionKey } from '@loomtiq/auth';
import type { AppDatabase } from '@loomtiq/db';
import { addDecimal, compareDecimal, subtractDecimal } from '@loomtiq/decimal';
import {
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
  type AuditedRow,
  type CommandDefinition,
  type WriteStamp,
} from '@loomtiq/write';
import { allocationCancel } from '../domain/permissions';
import {
  changeReservations,
  findReleasableReservations,
  type ReleasableReservation,
} from '../infra/reservation-repository';
import { changeBalancesTogether, type BalanceStep } from './balance-changes';
import type { InventoryPorts } from './ports';
import { refuse, refuseWith } from './line-support';

const NOTHING = '0';

export interface ReleaseReservationsFactoryInput {
  /** The principal's active branch, never a body field. */
  readonly branchId: string;
  readonly ports: Pick<InventoryPorts, 'unitCodes'>;
}

export interface ReleasedReservation {
  reservation: ReleasableReservation;
  /** What it still held, in the item's base unit. */
  quantity: string;
}

/** What a reservation still holds: reserved less issued less already released. */
export function heldOf(reservation: ReleasableReservation): string {
  return subtractDecimal(
    subtractDecimal(reservation.reservedBase, reservation.consumedBase),
    reservation.releasedBase,
  );
}

export function isOpen(reservation: ReleasableReservation): boolean {
  return compareDecimal(heldOf(reservation), NOTHING) > 0;
}

function releasedRowOf(
  released: ReleasedReservation,
  reasonCode: string,
  branchId: string,
): AuditedRow {
  const { reservation, quantity } = released;
  return {
    entity: 'reservation',
    entityId: reservation.id,
    action: 'update',
    branchId,
    fields: [
      {
        field: 'released_base',
        before: reservation.releasedBase,
        after: addDecimal(reservation.releasedBase, quantity),
      },
      { field: 'release_reason', before: null, after: reasonCode },
    ],
  };
}

/** Stock key id first, then reservation id, so racing commands take balances and holds alike. */
export function compareLockOrder(
  left: ReleasableReservation,
  right: ReleasableReservation,
): number {
  return left.stockKeyId.localeCompare(right.stockKeyId) || left.id.localeCompare(right.id);
}

/** Lowers what a balance holds for a reservation; less than that means the two disagree. */
export function unreservingStep(reservation: ReleasableReservation, quantity: string): BalanceStep {
  return {
    stockKeyId: reservation.stockKeyId,
    onHandChange: NOTHING,
    reservedChange: subtractDecimal(NOTHING, quantity),
    refuse: () => {
      throw new Error(
        `Stock key ${reservation.stockKeyId} holds less than ${quantity} reserved: the balance and reservation ${reservation.id} disagree.`,
      );
    },
  };
}

/**
 * Lets go of what open reservations of one branch still hold: the reservations first, by stock key id
 * then reservation id, then their balances, so racing commands lock alike. A reservation changed
 * since it was read is no longer open; the refusal names `conflictField`.
 */
export async function releaseOpenReservations(
  tx: AppDatabase,
  input: {
    stamp: WriteStamp;
    reasonCode: string;
    branchId: string;
    reservations: readonly ReleasableReservation[];
    /** The field of the calling command's body that the refusal points at. */
    conflictField: string;
  },
): Promise<{ released: ReleasedReservation[]; auditedRows: AuditedRow[] }> {
  const { stamp, branchId } = input;
  const released = [...input.reservations]
    .sort(compareLockOrder)
    .map((reservation) => ({ reservation, quantity: heldOf(reservation) }));
  const written = await changeReservations(tx, {
    stamp,
    changes: released.map(({ reservation, quantity }) => ({
      id: reservation.id,
      version: reservation.version,
      consumedBase: reservation.consumedBase,
      releasedBase: addDecimal(reservation.releasedBase, quantity),
    })),
  });
  const changedSince = released.find(({ reservation }) => !written.has(reservation.id));
  if (changedSince !== undefined) {
    refuseWith(
      allocationErrors.reservationNotOpen,
      input.conflictField,
      changedSince.reservation.id,
    );
  }
  await changeBalancesTogether(
    { tx, stamp },
    branchId,
    released.map(({ reservation, quantity }) => unreservingStep(reservation, quantity)),
  );
  return {
    released,
    auditedRows: released.map((one) => releasedRowOf(one, input.reasonCode, input.branchId)),
  };
}

/** Lets held stock go, with a reason; the stock is free for other requests at once. */
export function releaseReservationsCommand(
  factory: ReleaseReservationsFactoryInput,
): CommandDefinition<ReleaseReservationsCommand, ReleaseReservationsResult> {
  return {
    module: 'inventory',
    name: 'release_reservations',
    permission: { kind: 'catalogue', key: permissionKey(allocationCancel) },
    schema: releaseReservationsCommandSchema,
    commandId: (input) => input.commandId,
    resultSchema: releaseReservationsResultSchema,
    handle: async ({ tx, input, scope, stamp }) => {
      if (!scope.branchIds.includes(factory.branchId)) {
        refuse('branch', 'The branch is outside your scope.', factory.branchId);
      }
      const found = await findReleasableReservations(tx, input.reservationIds);
      const inBranch = found.filter((reservation) => reservation.branchId === factory.branchId);
      if (inBranch.length !== input.reservationIds.length) {
        throw new WriteError(WriteErrorCode.notFound, writeErrorMessage(WriteErrorCode.notFound));
      }
      const closed = inBranch.find((reservation) => !isOpen(reservation));
      if (closed !== undefined) {
        refuseWith(allocationErrors.reservationNotOpen, 'reservationIds', closed.id);
      }
      const { released, auditedRows } = await releaseOpenReservations(tx, {
        stamp,
        reasonCode: input.reasonCode,
        branchId: factory.branchId,
        reservations: inBranch,
        conflictField: 'reservationIds',
      });
      const codes = await factory.ports.unitCodes(tx, [
        ...new Set(released.map((one) => one.reservation.baseUnitId)),
      ]);
      return {
        result: {
          commandId: input.commandId,
          released: released.map(({ reservation, quantity }) => {
            const unit = codes.get(reservation.baseUnitId);
            if (unit === undefined) {
              throw new Error(`Base unit ${reservation.baseUnitId} has no unit code.`);
            }
            return { reservationId: reservation.id, quantity: { value: quantity, unit } };
          }),
        },
        auditedRows,
      };
    },
  };
}
