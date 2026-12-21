import { and, eq, inArray, ne } from 'drizzle-orm';
import { deleteRefreshTokens, type IamExecutor } from './revoke-user.js';
import { floorDevice, oauthAccessToken, oauthRefreshToken, session } from './schema.js';

export interface EndSessionsOnDeviceInput {
  /** The organisation of the caller. A device of another organisation has nothing here. */
  organizationId: string;
  deviceId: string;
  /** A session that stays, such as the sign-in that has just replaced the others. */
  exceptSessionId?: string;
}

/**
 * Deletes the tokens issued for the sessions. They go before the session: the link from a token to
 * its session is cleared when the session is deleted, and a token with no session would outlive it.
 */
export async function deleteSessionTokens(
  executor: IamExecutor,
  sessionIds: readonly string[],
): Promise<void> {
  if (sessionIds.length === 0) {
    return;
  }
  const refreshTokens = await executor
    .select({ id: oauthRefreshToken.id })
    .from(oauthRefreshToken)
    .where(inArray(oauthRefreshToken.sessionId, [...sessionIds]));
  await deleteRefreshTokens(
    executor,
    refreshTokens.map((row) => row.id),
  );
  await executor
    .delete(oauthAccessToken)
    .where(inArray(oauthAccessToken.sessionId, [...sessionIds]));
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
  const ended = await tx
    .select({ id: session.id })
    .from(session)
    .where(input.exceptSessionId ? and(onDevice, ne(session.id, input.exceptSessionId)) : onDevice);
  const sessionIds = ended.map((row) => row.id);
  await deleteSessionTokens(tx, sessionIds);
  if (sessionIds.length > 0) {
    await tx.delete(session).where(inArray(session.id, sessionIds));
  }
  return sessionIds.length;
}
