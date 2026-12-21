import { and, eq, ne } from 'drizzle-orm';
import { endSessions, type IamExecutor } from './revoke-user.js';
import { floorDevice, session } from './schema.js';

export interface EndSessionsOnDeviceInput {
  /** The organisation of the caller. A device of another organisation has nothing here. */
  organizationId: string;
  deviceId: string;
  /** A session that stays, such as the sign-in that has just replaced the others. */
  exceptSessionId?: string;
}

/**
 * Ends every session made on the organisation's device, with the tokens issued from them, and
 * returns how many sessions it ended. It runs inside the caller's transaction when given one.
 */
export async function endSessionsOnDevice(
  tx: IamExecutor,
  input: EndSessionsOnDeviceInput,
): Promise<number> {
  const [device] = await tx
    .select({ id: floorDevice.id })
    .from(floorDevice)
    .where(
      and(eq(floorDevice.organizationId, input.organizationId), eq(floorDevice.id, input.deviceId)),
    );
  if (!device) {
    return 0;
  }
  const onDevice = eq(session.deviceId, device.id);
  const sessionsOnDevice = await tx
    .select({ id: session.id })
    .from(session)
    .where(input.exceptSessionId ? and(onDevice, ne(session.id, input.exceptSessionId)) : onDevice);
  return endSessions(
    tx,
    sessionsOnDevice.map((row) => row.id),
  );
}
