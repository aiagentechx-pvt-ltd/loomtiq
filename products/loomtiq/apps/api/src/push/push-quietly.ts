import { Logger } from '@nestjs/common';

const pushLogger = new Logger('floor-push');

/** Runs after the command committed: a failed push is logged and changes nothing. */
export async function pushQuietly(push: Promise<void>, about: string): Promise<void> {
  try {
    await push;
  } catch (error) {
    pushLogger.warn(`Floor push for ${about} failed: ${String(error)}`);
  }
}
